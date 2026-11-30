# Shared by the checkers (most are checks/py/<id>.py over checks/py/g.py).
# $SLOP talks to the run's server as the admin; MEMBER_CREDS/MEMBER_XDG are the person.
# Each check prints one JSON line: {"check", "ok", "detail"}.
set -u
export SLOP RUN WORK MEMBER_CREDS MEMBER_XDG SLOP_SERVER SLOP_CREDENTIALS XDG_CONFIG_HOME
