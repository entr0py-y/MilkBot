import { config } from './config.js'

const URL = 'https://integrate.api.nvidia.com/v1/chat/completions'
const asText = content => content.filter(({ type }) => type === 'text').map(({ text }) => text).join('\n')

/** Pictures, video, sound and PDFs are left to Gemini. */
export const hasMedia = ({ input }) =>
  Array.isArray(input) && input.some(step => ['image', 'audio', 'video', 'document'].includes(step.type) || (step.type === 'user_input' && step.content.some(({ type }) => type !== 'text')))

function toMessages({ system_instruction, input }, examples) {
  const messages = system_instruction ? [{ role: 'system', content: system_instruction }] : []
  for (const [said, answered] of examples) messages.push({ role: 'user', content: said }, { role: 'assistant', content: answered })
  for (const step of typeof input === 'string' ? [{ type: 'user_input', content: [{ type: 'text', text: input }] }] : input) {
    if (step.type === 'user_input') messages.push({ role: 'user', content: asText(step.content) })
    else if (step.type === 'model_output') messages.push({ role: 'assistant', content: asText(step.content ?? []) })
    else if (step.type === 'function_call') {
      const call = { id: step.id, type: 'function', function: { name: step.name, arguments: JSON.stringify(step.arguments ?? {}) } }
      const last = messages.at(-1)
      if (last?.role === 'assistant') last.tool_calls = [...(last.tool_calls ?? []), call]
      else messages.push({ role: 'assistant', content: '', tool_calls: [call] })
    } else if (step.type === 'function_result') messages.push({ role: 'tool', tool_call_id: step.call_id, content: asText(step.result) })
  }
  return messages
}

/** Answers a Gemini Interactions request with a model on NVIDIA's API, in the same shape Gemini answers in. */
export async function askNvidia(request, { model, timeout, examples = [] }) {
  const tools = (request.tools ?? []).filter(({ type }) => type === 'function')
    .map(({ name, description, parameters }) => ({ type: 'function', function: { name, description, parameters } }))
  const schema = request.response_format?.schema
  const response = await fetch(URL, {
    method: 'POST',
    signal: AbortSignal.timeout(timeout),
    headers: { authorization: `Bearer ${config.nvidiaKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: toMessages(request, examples),
      // Answers in a fixed form can be about several people at once.
      max_tokens: schema ? 1500 : 700,
      temperature: schema ? 0 : 0.8,
      chat_template_kwargs: { enable_thinking: false },
      ...(tools.length && { tools }),
      ...(schema && { response_format: { type: 'json_schema', json_schema: { name: 'answer', schema } } })
    })
  })
  if (!response.ok) throw Object.assign(new Error(`NVIDIA answered ${response.status}`), { status: response.status })
  const message = (await response.json()).choices?.[0]?.message
  // What it thought before answering isn't part of the answer.
  const text = (message?.content ?? '').replace(/^[\s\S]*<\/think(?:ing)?>/i, '').trim()
  const calls = (message?.tool_calls ?? []).map(({ id, function: call }) => ({ type: 'function_call', id, name: call.name, arguments: JSON.parse(call.arguments || '{}') }))
  if (!text && !calls.length) throw Object.assign(new Error('NVIDIA gave an empty answer'), { status: 502 })
  return { backup: true, output_text: text, steps: [...(text ? [{ type: 'model_output', content: [{ type: 'text', text }] }] : []), ...calls] }
}
