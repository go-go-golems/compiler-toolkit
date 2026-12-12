# Apply to e2166f1 for 06-bail.sh only. Count dictionary rejections in
# the unfilled constant's slot. A successful fill would overwrite it.
from pathlib import Path
def change(path, old, new):
    p=Path("apps/js/"+path)
    s=p.read_text()
    assert s.count(old)==1, old
    p.write_text(s.replace(old,new))

change("src/whole.ts", "      mine.set(path,", """      if (epoch) console.error('claim', words.length, f.name, path, JSON.stringify(entries));
      mine.set(path,""")
change("runtime/ics.rtq", "macro PrototypeConstant(m: Map, key: Name, sfi: Object)", "macro PrototypeConstant(m: Map, key: Name, sfi: Object, c: int32, i: int32)")
change("runtime/ics.rtq", "PrototypeConstant(m, key, expected)", "PrototypeConstant(m, key, expected, c, i)")
change("runtime/ics.rtq", """      if (DictionaryFind(h.properties, key) >= 0) {
        return TheHoleConstant();""", """      const hit: int32 = DictionaryFind(h.properties, key);
      if (hit >= 0) {
        const cells: FixedArray = MapCells();
        const at: int32 = c + 3 + i;
        if (cells.objects[at] == SmiTag(0)) {
          WriteString(2, Concat5("dictionary ", Int32ToString(c), " ", UnsafeCast<String>(key), " "));
          WriteString(2, Concat5(Int32ToString(m.numberOfFields), " ", Int32ToString(InObjectProperties(m)), " ", Int32ToString(SmiUntag(PrototypeEpoch()))));
          const value: Object = OwnRawValue(h, hit);
          if (!DetailsIsAccessor(OwnDetails(h, hit)) && Is<JSFunction>(value) && UnsafeCast<JSFunction>(value).shared == sfi) {
            WriteString(2, " matching");
          }
          const posIndex: int32 = DescriptorLookup(m, "pos");
          if (posIndex >= 0) {
            WriteString(2, Concat3(" pos=", Int32ToString(SmiUntag(FieldHandler(m, DescriptorDetails(m.descriptors, posIndex), 0))), ""));
          }
          WriteString(2, "\\n");
        }
        if (Is<Smi>(cells.objects[at])) {
          cells.objects[at] = SmiTag(SmiUntag(UnsafeCast<Smi>(cells.objects[at])) + 1);
        }
        return TheHoleConstant();""")
change("runtime/builtins.rtq", "  const n: int32 = counts.length >> 2;", """  const cells: FixedArray = MapCells();
  let base: int32 = 0;
  while (base < cells.length) {
    const claim: FixedArray = UnsafeCast<FixedArray>(cells.objects[base + 2]);
    const size: int32 = (claim.length - 1) / 3;
    let j: int32 = 0;
    while (j < size) {
      const v: Object = cells.objects[base + 3 + j];
      if (Is<Smi>(v) && v != SmiTag(0)) {
        WriteString(2, Concat5("rejected ", Int32ToString(base), " ", Int32ToString(SmiUntag(UnsafeCast<Smi>(v))), "\\n"));
      }
      j = j + 1;
    }
    base = base + 3 + size;
  }
  const n: int32 = counts.length >> 2;""")
