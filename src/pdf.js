import sharp from 'sharp'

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
