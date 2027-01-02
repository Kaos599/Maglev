import unittest
from analyse import compare,clear
class Measurements(unittest.TestCase):
    def test_lead(self):
        self.assertFalse(clear([.095]*5,[.1]*5))
        self.assertFalse(clear([.005]*5,[.009]*5))
        self.assertFalse(clear([.002,.002,.11,.11,.11],[.1]*5))
        self.assertTrue(clear([.093]*5,[.1]*5))
    def test_pairing(self):
        a,b=[1,2,3,4,5],[2,3,4,100,1]
        row=compare(a,b)
        self.assertEqual(row['paired_ms'],-1000)
        self.assertEqual(row['separate_ms'],0)
        self.assertEqual(row['faster'],4)
