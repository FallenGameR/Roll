#!/bin/sh
# Страховка пробы мода: trial-guard.sh [секунд]. Кладёт /tmp/mod-trial и
# снимает моды (чистая прошивка), если интерфейс перезапустился - значит,
# мод его уронил, - или если за отведённое время флажок не убрали
# (rm /tmp/mod-trial - "мод принят"). Итог - в /tmp/mod-trial.result.
# Запускать отдельно от start: setsid trial-guard.sh 900 </dev/null >/dev/null 2>&1 &
END=$(( $(date +%s) + ${1:-900} ))
touch /tmp/mod-trial
rm -f /tmp/mod-trial.result
sleep 20
P=$(pidof xochitl)
while [ -f /tmp/mod-trial ] && [ "$(date +%s)" -lt "$END" ]; do
    sleep 2
    if [ "$(pidof xochitl)" != "$P" ]; then
        echo "crash $(date)" > /tmp/mod-trial.result
        break
    fi
done
if [ -f /tmp/mod-trial ]; then
    umount -q /etc/systemd/system/xochitl.service.d
    systemctl daemon-reload
    systemctl reset-failed xochitl
    systemctl restart xochitl
    [ -f /tmp/mod-trial.result ] || echo "timeout $(date)" > /tmp/mod-trial.result
    rm -f /tmp/mod-trial
else
    echo "accepted $(date)" > /tmp/mod-trial.result
fi
