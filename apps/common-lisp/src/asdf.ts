// CTK port for UIOP/ASDF 3.3.7.3. Keep implementation conditionals near
// their upstream portability hooks. Reject another version before patching.
export function asdfSource(source: string) {
  if (!source.includes(';;; This is ASDF 3.3.7.3:')) throw Error('expected ASDF 3.3.7.3 source');
  function edit(before: string, after: string) {
    const start = source.indexOf(before);
    if (start < 0 || source.indexOf(before, start + 1) >= 0) throw Error('ASDF port needs a unique match for ' + before);
    source = source.slice(0, start) + after + source.slice(start + before.length);
  }
  function supported(op: string) {
    const off = source.indexOf('\n' + op);
    const condition = source.slice(source.lastIndexOf('#-', off), off);
    if (!/^#-\(or abcl [a-z ]+\)$/.test(condition)) throw Error('ASDF port needs a support check for ' + op);
    edit(condition + '\n' + op, condition.replace('abcl', 'ctk abcl') + '\n' + op);
  }
  supported('(error "ASDF is not supported');
  supported("    (not-implemented-error 'getenv)");
  supported("      (not-implemented-error 'chdir)");
  supported("    (not-implemented-error 'raw-command-line-arguments)");
  edit('#+(or genera mcl mezzano) nil\n    #+lispworks sys:*line-arguments-list*',
       '#+(or ctk genera mcl mezzano) nil\n    #+lispworks sys:*line-arguments-list*');
  edit(':mcl :mezzano :mkcl :sbcl :scl (:smbx', ':mcl :mezzano :mkcl :ctk :sbcl :scl (:smbx');
  edit('#+sbcl (sb-ext:posix-getenv x)', '#+ctk (cdr (assoc x ctk::*asdf-settings* :test \'equal))\n    #+sbcl (sb-ext:posix-getenv x)');
  edit('#+(or abcl genera mezzano xcl) (truename', '#+(or ctk abcl genera mezzano xcl) (truename');
  edit('#+(or abcl genera mezzano xcl) (setf', '#+(or ctk abcl genera mezzano xcl) (setf');
  edit("#-mcl ,@'(:defaults defaults)", "#-(or mcl ctk) ,@'(:defaults defaults)");
  edit("#-(or abcl genera xcl) '*nil-pathname*", "#-(or ctk abcl genera xcl) '*nil-pathname*");
  edit("#+(or abcl genera xcl) '*default-pathname-defaults*", "#+(or ctk abcl genera xcl) '*default-pathname-defaults*");
  edit('#+(or abcl allegro clozure cmucl lispworks sbcl scl) :unspecific',
       '#+(or ctk abcl allegro clozure cmucl lispworks sbcl scl) :unspecific');
  return source;
}
