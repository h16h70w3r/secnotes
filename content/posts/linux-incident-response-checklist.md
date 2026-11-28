---
title: "Linux Incident Response: A First-Responder Checklist"
date: 2026-11-20
category: "Incident Response"
tags: [linux, ir, forensics]
description: "Your first 30 minutes on a compromised Linux host: isolate, identify, and collect evidence without destroying it."
---

A page comes in: *"host looks compromised."* What you do in the first 30 minutes determines whether you get answers or just a reboot. This is the checklist I run on a suspected-compromised Linux box.

## 0. Before you touch anything

- **Don't reboot.** RAM is the only place some evidence lives.
- Note the current time and keep a **timeline** of every action you take.
- Photograph the screen if there's anything running visibly.
- If the host is still spreading, cut it from the network — but prefer a NIC disable or a firewall rule over pulling the plug, so you can still work over a trusted console (iLO/iDRAC, IPMI, console).

## 1. Identify

```bash
# process tree, longest-running first
ps -eo pid,ppid,user,etime,args --sort=-etime | head -50

# full tree view
ps auxf
```

You're looking for: processes with suspicious names or long paths, children of `sshd` that shouldn't exist, cron-spawned binaries in `/tmp`, and anything running as a user that has no business running daemons.

## 2. Network

```bash
# listening and established sockets
ss -tulpn
ss -tan | grep ESTAB

# recent logins
last -20
lastb -20 2>/dev/null
```

Check every established outbound connection against the app's known upstreams. Unexpected egress to raw-IP VPSes is a classic beacon.

## 3. Persistence

Attackers come back. Check where they planted themselves:

```bash
crontab -l
ls -la /etc/cron.d /etc/cron.daily /var/spool/cron
systemctl list-units --type=service --state=running | grep -Ev 'systemd|dbus'
grep -n "curl\|wget\|base64\|/tmp" ~/.bashrc /etc/profile 2>/dev/null
```

Also audit `/etc/passwd` and `/etc/shadow` for **UID 0 accounts** that aren't `root` — a favorite trick.

## 4. Logs

```bash
journalctl --since "24 hours ago" --no-pager | less
tail -n 200 /var/log/auth.log
tail -n 200 /var/log/syslog
```

If logs are empty or the journal was rotated "suspiciously," the attacker touched the host longer than it looks. That's a finding in itself.

## 5. Capture evidence

Before fixing anything, snapshot what you have:

```bash
# memory (run early — it degrades as you work)
sudo liwap -o memdump-$(hostname).raw   # or volatility3's linuxkit

# disk, block by block
sudo dd if=/dev/sda of=disk-$(hostname).img bs=4M status=progress

# hash everything you copy
sha256sum memdump-*.raw disk-*.img | tee hashes.txt
```

Chain of custody: record who copied what, when, and where it went. Unhashed evidence doesn't survive a review.

## What not to do

| Temptation | Why not |
|---|---|
| Reboot to "fix" it | You just deleted your RAM |
| Delete the suspicious binary | You just deleted your sample |
| Investigate without a timeline | Your findings won't be reconstructable |
| "Quick fix" on a production host | Evidence > uptime, and you'll rebuild the box anyway |

The host gets rebuilt. The evidence is one-shot — capture it before you fix it.
