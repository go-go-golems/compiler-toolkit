// Chapter 9's terms. "file system" is an ordinary phrase that earlier chapters use before this one defines it, so
// only the bold definition counts; the other terms are spelled so that ordinary words (bind, completion) do not.
module.exports = [
  ['file system', '^file systems?$'],
  ['virtual file system', '[Vv]irtual file systems?|VFS', { cs: true }],
  ['inode', 'inodes?'],
  ['directory entry', 'directory entr(?:y|ies)'],
  ['path resolution', 'path resolution'],
  ['journaling', 'journaling|journaled'],
  ['namespace', 'name spaces?'],
  ['bind', '^bind$|bind and mount'],
  ['union directory', 'union director(?:y|ies)'],
  ['9P', '9P', { cs: true }],
  ['readiness I/O', 'readiness I/O|readiness-style'],
  ['completion I/O', 'completion I/O|completion-style'],
  ['completion queue', 'completion queues?|completion rings?'],
];
