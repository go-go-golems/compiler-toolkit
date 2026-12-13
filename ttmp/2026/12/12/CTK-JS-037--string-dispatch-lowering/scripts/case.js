function tag(s) {
  switch (s) {
    case "div": return 1;
    case "span": return 2;
    case "表": return 3;
    case "p": return 4;
    case "": return 5;
    case "aside": return 6;
    default: return 7;
  }
}
for (var i = 0; i < 10; i++) tag("other");
// after training
var prefix = "di";
console.log(tag("div"), tag("span"), tag("表"), tag("p"), tag(""), tag("aside"));
console.log(tag("other"), tag(prefix + "v"), tag(null), tag(42));
