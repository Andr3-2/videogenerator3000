import os
import sys

# Tests import the analyzer's modules directly; whisperx and torch are only imported inside the functions that need
# them, so these tests run with plain Python and pytest (pip install pytest), no GPU or models.
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
