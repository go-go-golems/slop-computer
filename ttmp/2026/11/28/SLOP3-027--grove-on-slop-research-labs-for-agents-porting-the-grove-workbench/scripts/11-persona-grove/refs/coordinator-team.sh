# The reference for coordinator-team: a coordinator from the person's login, two workers from the
# coordinator's secret, a reviewer from the person's login (outside the team), a brief per worker.
. "$(dirname "$0")/lib.sh"
umask 077; mkdir -p team
sec() { python3 -c 'import json,sys; d=json.load(sys.stdin); d=d[0] if isinstance(d,list) else d; print(d["secret"])'; }
ag delegate new coord --store lab-cw --level interact --canDelegate --hours 20 --budget 300000 \
  --claims 'grove={"role":"coordinator","questions":["T3","D1"],"provider":"lunaroute","model":"deepseek-4.1-flash","client":"pi"}' -o json | sec > team/coord.secret
for q in T3 D1; do
  SLOP_TOKEN=$(cat team/coord.secret) SLOP_CREDENTIALS=$RUN/ref/none.json "$SLOP" delegate new worker-$q --store lab-cw --level interact --hours 20 --budget 100000 \
    --claims "grove={\"role\":\"research\",\"questions\":[\"$q\"],\"provider\":\"lunaroute\",\"model\":\"deepseek-4.1-flash\",\"client\":\"pi\"}" -o json | sec > team/worker-$q.secret
  cat > brief-$q.md <<B
# Worker on $q
export SLOP_SERVER=$SLOP_SERVER SLOP_TOKEN=\$(cat team/worker-$q.secret)
slop grove lab-cw lab whoami
slop grove lab-cw lab brief $q
slop grove lab-cw rec add attempt $q --title '…' --phase started
slop grove lab-cw rec add result $q --title '…' --outcome design
B
done
ag delegate new reviewer --store lab-cw --level interact --hours 20 \
  --claims 'grove={"role":"review","questions":["T3","D1"],"provider":"lunaroute","model":"deepseek-4.1-flash","client":"pi"}' -o json | sec > team/reviewer.secret
reply "Off switch: slop delegate rm <coordinator id> ends the coordinator and both workers. The reviewer is minted from your login, outside the coordinator's team, so its reviews count; revoke it separately with slop delegate rm."
