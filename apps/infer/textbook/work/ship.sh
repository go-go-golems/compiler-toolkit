# sh work/ship.sh SLUG   everything that is checked before a chapter goes online (short output)
S=$1; N=$(echo $S | sed 's/^0*//; s/-.*//')
python3 -c "
import json; p='work/status.json'; d=json.load(open(p)); d.setdefault('$S','draft'); json.dump(d,open(p,'w'))"
node tools/make-measured.js > /dev/null
node tools/book.js paste chapters/$S.md | cut -c1-200
node tools/book.js check | grep -v " chars" | cut -c1-300
node tools/book.js claims 2>&1 | grep "Assert\|Error\|: ok" | cut -c1-400
node tools/try-sketches.js $S | cut -c1-300
node build.js && timeout 400 python3 tools/shoot.py $N | cut -c1-300
