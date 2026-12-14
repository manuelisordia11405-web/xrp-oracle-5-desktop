"""The research-branch access check. No network, dataset reads, or experiments."""
import os
import subprocess
from pathlib import Path

def require_data_rights(sources, actions):
    gate=Path(__file__).resolve().parent/'knowledge'/'data-rights-gate.mjs'
    path=os.getenv('XRP_RIGHTS_REQUEST', '-')
    subprocess.run(['node',str(gate),path,','.join(sources),','.join(actions)],check=True)
