function unpack(pixel) {
  const red = (pixel >>> 16) & 255
  const green = (pixel >>> 8) & 255
  return [red, green, pixel & 255]
}
return unpack(0x3366cc)
