import unittest
from analyze import classify, GATE_LINE


class Evidence(unittest.TestCase):
    def classify_shell(self, command, tail='', background=False):
        return classify(dict(command=command, tool='Bash', tail=tail, success=True, background=background))

    def test_gate(self):
        self.assertEqual(self.classify_shell('cd repo && npm run gate -- affected', background=True),
                         ('gate / affected', 'background launch'))
        self.assertIsNone(self.classify_shell('timeout 120 npm run gate -- full --dry-run'))

    def test_text_is_not_a_run(self):
        for command in ["grep 'npm test' diary", 'git commit -m "fix && npm test"', 'cat <<EOF\nnpm test\nEOF']:
            self.assertIsNone(self.classify_shell(command))

    def test_pipeline(self):
        self.assertEqual(self.classify_shell('npm test | tail', 'ℹ fail 1')[1], 'failure evidence')
        self.assertEqual(self.classify_shell('npm test | tail', '')[1], 'shell OK')

    def test_gate_clock(self):
        self.assertEqual(GATE_LINE.search('[ 11 min 19 s] uu  pass   test/packages/mid: checks-off 55').groups(),
                         ('11','19','uu','pass','test/packages/mid'))


class TimeBudget(unittest.TestCase):
    def test_overlaps(self):
        from analyze import wall_budget
        start = '2026-12-07T12:00:'
        calls = [dict(id=i, timestamp=start+s+'Z', output=dict(duration_ms=d))
                 for i, s, d in [('a','00',5000), ('b','03',5000), ('read','02',2000)]]
        doc = dict(timing=dict(started_at=start+'00Z', duration_seconds=10), tool_calls=calls)
        self.assertEqual(wall_budget(doc, {'a','b'}), dict(wallMs=10000, testMs=6000, writingMs=4000))

    def test_mixed_commands(self):
        from analyze import test_only_shell
        self.assertTrue(test_only_shell('cd apps/c && npm test 2>&1 | tail -20'))
        self.assertFalse(test_only_shell('npm test &'))
        self.assertFalse(test_only_shell('npm test && git commit -m done'))
