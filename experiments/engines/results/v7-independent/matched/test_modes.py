import unittest
from diagnostic import options, order

class Modes(unittest.TestCase):
    def test_limits(self):
        self.assertEqual(options("aria8"), ["--split=8", "--max-connection-per-server=8"])
        self.assertEqual(options("aria"), [])
        self.assertRaises(ValueError, options, "typo")

    def test_rotation(self):
        self.assertEqual(len(set(order(i)[0] for i in range(4))), 4)
        for i in range(4):
            self.assertCountEqual(order(i), ["aria", "aria8", "maglev", "default"])
