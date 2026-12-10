// crypto: the ciphertext's length and its first characters (decrypt throws when it does not give TEXT back)
function __checksum(name) { return name === 'Encrypt' ? encrypted.length + ' ' + encrypted.slice(0, 16) : 'ok'; }
