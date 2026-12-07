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
    def test_detached_completion(self):
        from analyze import completion_times, command_interval, millis
        stamp = '2026-12-07T17:25:59Z'
        notice = '<task-notification><tool-use-id>call</tool-use-id><status>completed</status></task-notification>'
        end = completion_times({'turns':[dict(role='user', content=notice, timestamp=stamp)]})
        row = dict(tool='Bash', id='call', at='2026-12-07T17:13:37Z', ms=1500)
        label = ('gate / affected', 'background launch')
        self.assertEqual(command_interval(row, label, end)['end'], millis(stamp))
        self.assertIsNone(command_interval(row, label, {}))

    def test_mixed_commands(self):
        from analyze import test_only_shell
        self.assertTrue(test_only_shell('cd apps/c && npm test 2>&1 | tail -20'))
        self.assertFalse(test_only_shell('npm test &'))
        self.assertFalse(test_only_shell('npm test && git commit -m done'))
