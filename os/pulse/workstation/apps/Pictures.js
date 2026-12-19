let requests = 0
function totals(images) {
  const count = images.length
  const bytes = images.reduce((sum, row) => sum + row.size, 0)
  return { count, bytes }
}

export async function summarize(input, os) {
  const serial = ++requests
  const listing = await os.call('files', 'list', { all: true })
  const images = listing.rows.filter((row) => row.mime.startsWith('image/'))
  const result = totals(images)
  return { serial, ...result }
}
