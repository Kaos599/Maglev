import unittest
from verify import outcome
class Proof(unittest.TestCase):
    def test_mixed(self):
        self.assertFalse(outcome('rotate',0,b'AB',2))
        self.assertTrue(outcome('rotate',1,None,2))
        self.assertTrue(outcome('rotate',0,b'BB',2))
        self.assertFalse(outcome('rotate',1,b'BB',2))
    def test_positive(self):
        self.assertTrue(outcome('stable',0,b'AA',2))
        self.assertFalse(outcome('stable',1,None,2))
        self.assertFalse(outcome('stable',0,b'A',2))
    def test_disk(self):
        self.assertTrue(outcome('full',1,None,2))
        self.assertFalse(outcome('full',0,b'AA',2))
from verify import gaps
class Deadline(unittest.TestCase):
    def test_earlier_no_credit(self):
        self.assertEqual(gaps([{'body':True,'t':.9,'a':0},{'body':True,'t':1,'a':2,'sent':1.01,'wait':8},{'body':True,'t':2,'a':2}]),[.99])
