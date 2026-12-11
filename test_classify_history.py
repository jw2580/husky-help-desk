import unittest
from unittest.mock import patch
from io import StringIO
from contextlib import redirect_stdout
import json
from pathlib import Path
from main import classify_history

FIXTURE = Path(__file__).with_name('history_test.json')


class TestClassifyHistory(unittest.TestCase):
    def setUp(self):
        self.history = json.loads(FIXTURE.read_text(encoding='utf-8'))

    def run_classification(self, choices, history=None):
        if history is None:
            history = self.history
        output = StringIO()
        with patch('main.load_data', return_value=history) as loader:
            with patch('builtins.input', side_effect=choices):
                with redirect_stdout(output):
                    classify_history()
            loader.assert_called_with('history.json')
        return output.getvalue()

    def check_counts(self, choice, expected, history=None):
        output = self.run_classification([choice, '0'], history)
        results = output.split('CLASSIFICATION RESULTS\n')[1]
        actual = {}
        for line in results.splitlines():
            if ': ' in line and not line.startswith('Total queries:'):
                category, count = line.rsplit(': ', 1)
                actual[category] = int(count)
        self.assertEqual(actual, expected)
        self.assertIn(f'Total queries: {sum(expected.values())}', results.splitlines())

    def test_01_office(self):
        self.check_counts('1', {'registrar': 3, 'it': 2, 'housing': 2, 'financial_aid': 1, 'international_student': 1, 'unknown': 1})

    def test_02_policy(self):
        self.check_counts('2', {'Official transcripts': 3, 'Duo authentication': 2, 'Housing cancellation': 1, 'Tuition deadlines': 1, 'No policy': 3})

    def test_03_day(self):
        self.check_counts('3', {'2026-12-01': 3, '2026-12-02': 2, '2027-01-05': 3, '2027-02-10': 2})

    def test_04_month(self):
        self.check_counts('4', {'2026-12': 5, '2027-01': 3, '2027-02': 2})

    def test_05_year(self):
        self.check_counts('5', {'2026': 5, '2027': 5})

    def test_06_language(self):
        self.check_counts('6', {'English': 7, 'French': 2, 'Spanish': 1})

    def test_07_decision(self):
        self.check_counts('7', {'answered': 5, 'human': 4, 'refused': 1})

    def test_08_fact_check(self):
        self.check_counts('8', {'No claims removed': 8, 'Unsupported claims removed': 2})

    def test_09_no_policy(self):
        self.check_counts('2', {'No policy': 3}, self.history[7:])

    def test_10_empty_history(self):
        output = self.run_classification([], [])
        self.assertIn('No email history available yet.', output)

    def test_11_invalid_option(self):
        output = self.run_classification(['99', '0'])
        self.assertIn('Invalid option. Please try again.', output)
        self.assertNotIn('CLASSIFICATION RESULTS', output)

    def test_12_repeated_classification(self):
        output = self.run_classification(['1', '1', '0'])
        self.assertEqual(output.count('registrar: 3\n'), 2)
        self.assertEqual(output.count('Total queries: 10\n'), 2)

    def test_13_privacy(self):
        output = self.run_classification(list('12345678') + ['0'])
        for record in self.history:
            for key in ['email_id', 'subject', 'body', 'reply', 'staff_note']:
                self.assertNotIn(record[key], output)
            for claim in record['left_out']:
                self.assertNotIn(claim, output)
        self.assertNotIn('2714826', output)
        self.assertNotIn('Emily Carter', output)

    def test_15_primary_policy_only(self):
        self.check_counts('2', {'Official transcripts': 1}, self.history[:1])

    def test_16_exit_without_classification(self):
        output = self.run_classification(['0'])
        self.assertNotIn('CLASSIFICATION RESULTS', output)

    def test_14_single_record(self):
        self.check_counts('1', {'registrar': 1}, self.history[:1])


if __name__ == '__main__':
    unittest.main()
