import sharp from 'sharp'

/** Whether a WhatsApp document is a PDF. */
export const isPdfDocument = ({ mimetype = '', fileName = '' } = {}) =>
  mimetype.split(';')[0].trim().toLowerCase() === 'application/pdf' || /\.pdf$/i.test(fileName.trim())

/** Safe PDF filename without the extension. Empty when nothing usable is left. */
export const cleanPdfName = raw =>
  String(raw ?? '').replace(/\.pdf$/i, '').replace(/[^\p{L}\p{M}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').replace(/^[ .]+/, '').slice(0, 60).trim()

// A4 in points, which is what PDF measures in.
const SHORT = 595, LONG = 842, MARGIN = 14

/** A photo at a size that prints sharp on A4 without making the file huge. */
async function page(photo) {
  const { data, info } = await sharp(photo).rotate().resize(1700, 1700, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#fff' }).toColourspace('srgb').jpeg({ quality: 78 }).toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

/**
 * One photo per A4 page, upright or sideways like the photo. A PDF can hold JPEGs as they are, so this needs no library.
 * `photos` are functions that fetch each one, so only one is being worked on at a time.
 */
export async function makePdf(photos, title = 'photos') {
  const objects = []
  const add = (dictionary, stream) => {
    objects.push(stream ? [Buffer.from(`<< ${dictionary} /Length ${stream.length} >>\nstream\n`), stream, Buffer.from('\nendstream')] : [Buffer.from(`<< ${dictionary} >>`)])
    return `${objects.length} 0 R`
  }
  const catalog = add('/Type /Catalog /Pages 2 0 R')
  const tree = objects.push(null) && '2 0 R'
  const pages = []
  for (const fetchPhoto of photos) {
    const { data, width, height } = await page(await fetchPhoto())
    const [w, h] = width > height ? [LONG, SHORT] : [SHORT, LONG]
    const scale = Math.min((w - MARGIN * 2) / width, (h - MARGIN * 2) / height)
    const [drawnW, drawnH] = [width * scale, height * scale]
    const image = add(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, data)
    const place = `q ${drawnW.toFixed(2)} 0 0 ${drawnH.toFixed(2)} ${((w - drawnW) / 2).toFixed(2)} ${((h - drawnH) / 2).toFixed(2)} cm /P Do Q`
    const contents = add('', Buffer.from(place))
    pages.push(add(`/Type /Page /Parent ${tree} /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /P ${image} >> >> /Contents ${contents}`))
  }
  objects[1] = [Buffer.from(`<< /Type /Pages /Kids [${pages.join(' ')}] /Count ${pages.length} >>`)]
  const info = add(`/Title <feff${Buffer.from(title, 'utf16le').swap16().toString('hex')}>`)

  const parts = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')]
  let at = parts[0].length
  const write = buffer => { parts.push(buffer); at += buffer.length }
  const offsets = objects.map((chunks, index) => {
    const start = at
    write(Buffer.from(`${index + 1} 0 obj\n`))
    chunks.forEach(write)
    write(Buffer.from('\nendobj\n'))
    return start
  })
  const table = at
  write(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root ${catalog} /Info ${info} >>\nstartxref\n${table}\n%%EOF\n`))
  return Buffer.concat(parts)
}

/**
 * Re-compresses embedded JPEG images inside a classic, unlocked PDF and rebuilds its xref table.
 * Returns { data, originalBytes, bytes } when smaller, or { reason: 'locked' | 'alreadySmall' }.
 */
export async function compressPdf(input, { maxSide = 1400, quality = 62 } = {}) {
  const originalBytes = input.length
  const text = input.toString('latin1')
  if (!text.startsWith('%PDF-')) return { reason: 'locked' }
  if (/\/(?:Encrypt|ByteRange|ObjStm)\b|\/Type\s*\/XRef\b/.test(text)) return { reason: 'locked' }

  const headerEnd = text.search(/\b\d+\s+\d+\s+obj\b/)
  const xrefAt = text.lastIndexOf('\nxref')
  const trailerAt = text.lastIndexOf('trailer')
  const rootMatch = /\/Root\s+(\d+\s+\d+\s+R)/.exec(text.slice(Math.max(0, trailerAt)))
  if (headerEnd < 0 || xrefAt < 0 || trailerAt < 0 || !rootMatch) return { reason: 'locked' }
  const infoMatch = /\/Info\s+(\d+\s+\d+\s+R)/.exec(text.slice(trailerAt))

  // Parse classic top-level objects without disturbing binary streams.
  const objects = new Map()
  let pos = headerEnd
  while (pos < xrefAt) {
    const start = /(\d+)\s+(\d+)\s+obj\s*/g
    start.lastIndex = pos
    const match = start.exec(text)
    if (!match || match.index >= xrefAt) break
    const id = Number(match[1]), gen = Number(match[2])
    const bodyStart = match.index + match[0].length
    const endIdx = text.indexOf('endobj', bodyStart)
    if (endIdx < 0 || endIdx > xrefAt) return { reason: 'locked' }
    objects.set(id, { id, gen, body: input.subarray(bodyStart, endIdx) })
    pos = endIdx + 6
  }
  // The list at the end has a line for every number up to the highest, so a made-up one could fill the phone's memory.
  const maxId = [...objects.keys()].reduce((most, id) => Math.max(most, id), 0)
  if (!objects.size || maxId > objects.size * 10 + 1000) return { reason: 'locked' }

  let changed = 0
  for (const entry of objects.values()) {
    const raw = entry.body.toString('latin1')
    const streamMatch = /\bstream(?:\r\n|\n)/.exec(raw)
    if (!streamMatch) continue
    const dict = raw.slice(0, streamMatch.index)
    if (!/\/Subtype\s*\/Image\b/.test(dict) || !/\/Filter\s*(?:\/DCTDecode\b|\[\s*\/DCTDecode\s*\])/.test(dict)) continue
    if (/\/SMask\b|\/Mask\b|\/DeviceCMYK\b|\/Indexed\b/.test(dict)) continue
    // The length may also stand in an object of its own.
    const [, length, isElsewhere] = /\/Length\s+(\d+)(\s+\d+\s+R\b)?/.exec(dict) ?? []
    const declaredLen = Number(isElsewhere ? objects.get(Number(length))?.body.toString('latin1').trim() : length)
    if (!(declaredLen > 0)) continue
    const dataStart = streamMatch.index + streamMatch[0].length
    if (dataStart + declaredLen > entry.body.length) continue
    const jpeg = entry.body.subarray(dataStart, dataStart + declaredLen)
    const afterStream = entry.body.subarray(dataStart + declaredLen)
    try {
      const { channels } = await sharp(jpeg).metadata(), isGray = channels === 1
      if (!isGray && channels !== 3) continue
      // The PDF says which colours these are, so they stay the numbers they are.
      let pipeline = sharp(jpeg, { ignoreIcc: true }).resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true })
      pipeline = isGray ? pipeline.greyscale() : pipeline.toColourspace('srgb')
      const { data: smaller, info } = await pipeline.jpeg({ quality, mozjpeg: true }).toBuffer({ resolveWithObject: true })
      if (smaller.length >= jpeg.length * 0.95) continue
      const newDict = dict
        .replace(/\/Length\s+\d+(?:\s+\d+\s+R\b)?/, `/Length ${smaller.length}`)
        .replace(/\/Width\s+\d+\b/, `/Width ${info.width}`)
        .replace(/\/Height\s+\d+\b/, `/Height ${info.height}`)
      entry.body = Buffer.concat([Buffer.from(newDict, 'latin1'), Buffer.from('stream\n', 'latin1'), smaller, afterStream.length ? afterStream : Buffer.from('\nendstream\n', 'latin1')])
      changed++
    } catch { /* Keep the original image stream if sharp can't decode it. */ }
  }

  if (!changed) return { reason: 'alreadySmall' }
  const header = input.subarray(0, headerEnd)
  const parts = [header]
  let at = header.length
  const offsets = new Map()
  const write = buf => { parts.push(buf); at += buf.length }
  const ordered = [...objects.values()].sort((a, b) => a.id - b.id)
  for (const { id, gen, body } of ordered) {
    offsets.set(id, { offset: at, gen })
    write(Buffer.from(`${id} ${gen} obj\n`, 'latin1'))
    write(body)
    if (body.length && body[body.length - 1] !== 0x0a) write(Buffer.from('\n', 'latin1'))
    write(Buffer.from('endobj\n', 'latin1'))
  }
  const tableAt = at
  const rows = ['0000000000 65535 f \n']
  for (let i = 1; i <= maxId; i++) {
    const found = offsets.get(i)
    rows.push(found ? `${String(found.offset).padStart(10, '0')} ${String(found.gen).padStart(5, '0')} n \n` : '0000000000 65535 f \n')
  }
  write(Buffer.from(`xref\n0 ${maxId + 1}\n${rows.join('')}trailer\n<< /Size ${maxId + 1} /Root ${rootMatch[1]}${infoMatch ? ` /Info ${infoMatch[1]}` : ''} >>\nstartxref\n${tableAt}\n%%EOF\n`, 'latin1'))
  const data = Buffer.concat(parts)
  return data.length < originalBytes * 0.95 ? { data, originalBytes, bytes: data.length } : { reason: 'alreadySmall' }
}
