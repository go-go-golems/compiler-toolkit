function read(measured, fallback) {
  return measured ?? fallback
}
return [read(0, 12), read(null, 12), read(9, 12)]
