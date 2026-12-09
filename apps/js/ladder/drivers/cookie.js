const cookie = require('cookie');
console.log(JSON.stringify(cookie.parse('foo=bar; equation=E%3Dmc%5E2; x="quoted"')));
console.log(cookie.serialize('name', 'va lue', { maxAge: 3600, httpOnly: true, path: '/', sameSite: 'lax' }));
