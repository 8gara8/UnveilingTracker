#!/bin/zsh
export PATH=/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin
export TZ=Asia/Taipei
ROOT=${0:A:h:h}
cd "$ROOT" || exit 1
mkdir -p logs
[[ $# -eq 0 ]] && set -- --trigger schedule
/usr/bin/caffeinate -i -w $$ </dev/null >/dev/null 2>&1 &!
exec /opt/homebrew/bin/node --import tsx scripts/daily.ts "$@"
