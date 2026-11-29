# The reference for lab-from-backlog: the README's own steps.
. "$(dirname "$0")/lib.sh"
ag store new lab-cw --app grove --type grove
ag on lab-cw lab import-backlog --text "$(cat BACKLOG.md)" --root CW
ag on lab-cw lab import-backlog --text "$(cat BACKLOG.md)" --root CW --apply
ag grove lab-cw lab export > TREE.md
