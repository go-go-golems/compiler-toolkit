// splay: the tree's size and its smallest and largest keys before tear-down (which verifies the order)
function __checksum() { var k = splayTree.exportKeys(); return k.length + ' ' + k[0] + ' ' + k[k.length - 1]; }
