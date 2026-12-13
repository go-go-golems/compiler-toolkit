class Label {
  label() { return this.prefix }
}
class Row extends Label {
  #id
  constructor(id) { super(); this.#id = id; this.prefix = "row" }
  label() { return super.label() + this.#id }
  static owns(x) { return #id in x }
}
const row = new Row(7)
const other = Object.create(Row.prototype)
console.log(row.label(), Row.owns(row), other instanceof Row, Row.owns(other))
