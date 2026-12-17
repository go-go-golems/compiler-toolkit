"""Keep the VM's outer packet snapshot while replacing array flattening."""
from pathlib import Path
import runpy
import sys

driver = runpy.run_path(str(Path(__file__).with_name('40-drive.py')))
driver['execute'](Path(sys.argv[1]), *sys.argv[2:], variants=driver['snapshot'])
