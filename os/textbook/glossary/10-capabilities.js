// Chapter 10's terms. Chapter 3 tells Hardy's story and uses "confused deputy", "attenuation" and "rights" in passing,
// and the preface says handles "can be attenuated and revoked", so those terms count only in the forms this chapter
// introduces: the bare bold word, and phrases specific to it.
module.exports = [
  ['access matrix', 'access matri(?:x|ces)'],
  ['access control list', 'access control lists?|ACLs?', { cs: true }],
  ['confused deputy', '^confused deput(?:y|ies)$|confused-deputy'],
  ['principle of least authority', 'principle of least authority|POLA', { cs: true }],
  ['attenuation', '^attenuation$|attenuated keys?|attenuated handles?'],
  ['revocation', 'revocation|revocable'],
  ['caretaker', 'caretakers?'],
  ['membrane', 'membranes?'],
  ['object capability', 'object capabilit(?:y|ies)|object-capability'],
  ['rights', '^rights$|rights masks?'],
];
