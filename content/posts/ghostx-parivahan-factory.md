---
title: "One GitHub account, 86 repos, 6.5 months: inside the GhostX mParivahan fraud factory"
date: 2026-11-28
category: "Malware Analysis"
tags: [android, malware, ghostx, parivahan, smishing]
description: "It started with a 'challan due' SMS. I analyzed the APK behind the campaign — and found a six-month, 86-repo Android banking-fraud factory running in the open on GitHub."
---

It started with a text message.

<figure>
  <img src="../images/ghostx-parivahan-factory/sms-campaign.jpeg" alt="The campaign SMS: a traffic challan payment alert" loading="lazy">
  <figcaption>The campaign SMS that started this — a traffic challan payment alert.</figcaption>
</figure>

The message did exactly what millions of Indians get: it claimed a traffic **challan** was pending and needed to be paid online, and it used the one name everyone already trusts — **mParivahan**, the government portal for challans, driving licences and vehicle documents. Urgency, authority, one tap to pay. That's the whole trick.

This particular thread of the campaign led to an Android APK. I had the file in hand, and I never installed it — everything in this post is **static analysis of the raw bytes**: zip unpacking, manifest and DEX disassembly, offline decryption of the embedded payloads, and passive checks on the infrastructure. I wanted to know two things: *what does it do*, and *where did it come from*.

The answer to the second question is the interesting one. **The APK came from a public GitHub account that had been shipping one numbered malware build after another — for six and a half months, in the open.**

## 1. First look at the APK

| Item | Value |
|---|---|
| Size | 9,234,922 bytes |
| SHA-256 | `388985a9ce5f0847ca33708113860a3434bdf33a1bd93bc4dd8f35192fddb4c1` |
| Display name | **Mparivahan NextGen** |
| Package | `com.ss5t.gf0b.y5pn` (random gibberish — *not* the official mParivahan package) |
| Version | 0.4.684, minSdk 26 (Android 8+), targetSdk 35 |
| Signature | **AOSP debug certificate** — `CN=Android, O=Android, android@android.com`, valid 2008–2035 |

That certificate is the stock *debug* key that ships with the Android source tree. No developer identity, no cost to create. And a hash lookup on the outer APK turned up… nothing.

<figure>
  <img src="../images/ghostx-parivahan-factory/virustotal-no-records.png" alt="VirusTotal lookup showing no public records for the APK hash" loading="lazy">
  <figcaption>No public detection footprint for the outer hash (checked Nov 28, 2026).</figcaption>
</figure>

Note the careful wording: *no public detection footprint found* — I'm not claiming "undetected", because the lookup path matters (more in the method section). But the picture is: a fresh build, a throwaway signing key, no public records anywhere. The right shape for something about to be distributed by the thousand.

## 2. How an SMS becomes an install

The campaign chain is simple and it repeats:

1. SMS/WhatsApp: *"challan due / pay online / licence renewal"*
2. A short URL — `tinyurl`, `short.gy`, `cutlink.now` — one click, no warning
3. A landing page: fake mParivahan, fake e-Challan, or a fake Google Play *"Update Available"* screen — sometimes served from a **compromised legitimate business domain**, so there's no fresh-domain blocklist hit
4. The APK downloads. The install is *guided* (you'll see how, in a moment).

Here's what I captured from this thread — the sender-number OSINT, the landing page on urlscan, and the web request behind the SMS link:

<figure>
  <img src="../images/ghostx-parivahan-factory/sender-number-osint.png" alt="OSINT lookup results on the sending number" loading="lazy">
  <figcaption>OSINT on the sending number.</figcaption>
</figure>

<figure>
  <img src="../images/ghostx-parivahan-factory/urlscan-scan.png" alt="urlscan.io capture of the campaign landing page" loading="lazy">
  <figcaption>urlscan.io capture of the campaign's landing page.</figcaption>
</figure>

<figure>
  <img src="../images/ghostx-parivahan-factory/phishing-page-request.png" alt="The web request made by the campaign page" loading="lazy">
  <figcaption>The web request behind the SMS link — the fake payment flow, captured.</figcaption>
</figure>

One detail that reframes everything: in this era of the campaign, the APK itself was hosted **on GitHub** — public repos and raw-asset URLs. GitHub's storage and CDN do the distribution for free, and takedowns are per-repo, which matters a lot later in this story.

## 3. The kill chain

The APK is three stages.

### Stage 1 — the dropper (what the SMS delivers)

There are only **two classes** in `classes.dex`. Everything happens in `attachBaseContext()`:

- Decrypt asset `VV0z60jb5ae2` (AES-256-CBC; the key is the XOR of two 32-byte arrays hardcoded in the DEX) → a second-stage DEX
- Load it **in memory** via `InMemoryDexClassLoader` — the API that appeared exactly at minSdk 26, Android 8. The sample's minimum SDK is a fingerprint.
- **Swap the app's ClassLoader** by reflection into `ActivityThread`, so the manifest-declared components resolve to the malicious stage-2 classes
- Start a poller that every 15 seconds checks whether `com.veltrix.documents` is present — and force-launches it (AlarmManager backup, launch-intent fallback)

Stage 1 contains nothing you'd recognize as a bank robber. It's a delivery mechanism.

### Stage 2 — the fake Play Store (in memory, 39 classes)

Stage 2 renders a fake Google Play page from an HTML asset: *"Update Available — To use this app, download the latest version"*, a fake **4.7★ / "3.12M reviews"**, a "critical security vulnerability patch" blurb, the Google footer. Its own "More info" section honestly lists: *Internet access, Install unknown apps, Storage access*.

Click **Update** and the activity relaunches itself, repeatedly, until you grant it **"Install unknown apps"**. Then it:

- decrypts an 8.7 MB asset (a second, rotated AES key) → `base.apk`
- installs it through `PackageInstaller` with *deliberate* anti-detection timing — log lines like `PRE-WARM: committing session early — BLL scan starts NOW`, pre-warming the Play Protect scan so the install lands on a clean verdict
- brings up a **local VPN service** (interface `10.99.0.1`) during install. The log says it all: `VPN required to install.`
- uses a PendingIntent background-activity-launch bypass, with a `/system/bin/sh` launch fallback

I've seen staged loaders before. I haven't seen one this frank about its own tricks in the log strings.

### Stage 3 — the banking trojan (`com.veltrix.documents`)

`base.apk` is a full Kotlin/Gradle app — four DEX files, AndroidX, OkHttp, gRPC, and a Firebase stack (Firestore, FCM, RTDB, Storage) wired to a project named **`ghostx-panel`**. It's signed with a fresh self-signed certificate dated **twelve days** before I looked at it.

The permissions that matter: `READ_SMS`, `RECEIVE_SMS`, `SEND_SMS`, `RECEIVE_MMS`, `CALL_PHONE`, `READ_PHONE_STATE`, `BIND_NOTIFICATION_LISTENER_SERVICE`, `RECEIVE_BOOT_COMPLETED`, and friends.

And what it harvests — straight from the component and string tables:

| Data | What's in the code |
|---|---|
| **Card number + CVV + expiry + name** | `CardPaymentActivity` — a fake challan payment form |
| **UPI PIN (4–6 digits)** | `UpIPinActivity`, `VerifyingUpiPinActivity`, `WrongUpiPinActivity` — PhonePe-styled PIN screens |
| **Entire SMS inbox, real-time** | `SmsReceiver`, `SmsSyncer` — historical + realtime batch upload |
| **All notifications (bank OTPs)** | `MyNotificationListener` — and it nags you to grant notification access |
| **Call forwarding + outbound SMS** | `*#21#` verify flow, `SEND_SMS`, `CALL_PHONE` |
| **Device / SIM / location profile** | dual-SIM state, `android_id`, IP, latitude/longitude |

So: **no, it's not "just" a credit-card scam.** The card form is the lure stage. The consistent end-game across this family is draining UPI and bank accounts — and card + PIN + OTP + call-forwarding is the full toolkit for moving money out of an Indian bank account without the owner noticing until it's gone.

```
 SMS lure ──► fake mParivahan/Play page ──► Stage-1 dropper APK (2 classes, debug cert)
                                            │  AES-decrypt asset, in-memory DEX,
                                            │  classloader swap (ActivityThread)
                                            ▼
                                      Stage-2 (39 classes, in memory):
                                      fake Play "Update" UI → forces
                                      "Install unknown apps" permission
                                            │  decrypts 8.7 MB asset → base.apk
                                            │  PackageInstaller + Play-Protect
                                            │  "PRE-WARM" + VPN + BAL bypass
                                            ▼
                                      Stage-3 trojan (com.veltrix.documents)
                                            │
         ┌───────────────┬──────────────────┼────────────────────┐
         ▼               ▼                  ▼                    ▼
    Card+CVV+expiry  UPI PIN screen    SMS+notifications     call-forwarding
    (fake challan    (fake GPay/       (banking OTPs)        (*#21#) + SMS
    payment)         PhonePe)                          sending
         └───────────────┴──────────┬────────────────────┘
                                    ▼
                     Firebase C2: ghostx-panel (disabled 11/28)
                     successor: andromeda-d389d + api.cloudsettle.org (LIVE)
                     + Telegram bot device registry
```

## 4. Where the APK actually came from

This is where the story changes. I had the C2, the packages, the branding strings. And because this campaign had been distributing from GitHub, I did the obvious thing and looked.

There it was:

<figure>
  <img src="../images/ghostx-parivahan-factory/github-burner-profile.png" alt="The burner GitHub account that hosted all the builds" loading="lazy">
  <figcaption>The burner account that hosted all the builds — no name, no bio, no followers.</figcaption>
</figure>

**`hdvsbsja59-oss`** — a public GitHub account with:

- **84 repositories, numbered 1–86** (two deleted, one emptied)
- **One APK per repository**, on roughly a weekly cadence, **May 17 → Nov 27, 2026** — 195 days
- Created **May 17, 2026 — the same day as build #1**
- Zero followers, zero following, no bio, no name, no email, no location
- My sample is **repo #86** — the newest build, created Nov 27

A burner account that *is* the factory. Public, numbered, running in the open.

<figure>
  <img src="../images/ghostx-parivahan-factory/github-first-repo.png" alt="Repo #1, the first build in the series" loading="lazy">
  <figcaption>Repo #1 — created the same day the account was made.</figcaption>
</figure>

I downloaded all 83 surviving APKs and ran them through the same static pipeline. 83 builds, **80 unique APKs** (three pairs were identical rebuilds). What follows is the shape of the production line.

### Twelve loader series, one account

| Series | Builds | What was new |
|---|---|---|
| S1–S2 | May | First builds; encrypted manifest + resources; AOSP-release-signed |
| S3 | May–Jun, ~30 builds | The "np" line: `libnp_protect_res.so` + **one fresh throwaway cert per build** (random DN, all valid to 2051) — certificate-based clustering, killed |
| S4 | May | Renamed one-off `.so` libs, random-word app names ("Druith", "Chondromyoma") |
| S5 | Jul | The operator's own identity appears: cert `O=np, CN=np, L=Nanjing, Jiangsu` — valid to the year **3020** |
| S6 | Jul–Aug | **The entire zip mangled**: every entry encrypted, fake nested paths like `AndroidManifest.xml/META-INF/CERT.SF` — even `unzip -l` shows lies |
| S7 | Sep | Telegram bot channel + "nextgenmparivahan" branding; `CN=editor` production key (valid to 2115) |
| S8 | Sep–Oct | **The disguise pivot**: package names stop saying parivahan — they impersonate telecom carriers (Jio, Telenor, AT&T, BSNL), utility apps (grocery lists, sleep sounds), system apps. C2 slots ship as `example.com` placeholders; the real endpoint is injected at runtime |
| S9 | Oct | Java-only ~16 MB apps signed with a **stolen Mattermost "QA Team" certificate** |
| S10 | Nov | Pure-Java droppers (my sample's line), ShadowHook, and app names with **zero-width spaces** between the letters of "mParivahan" |
| S11 | Nov | An impersonated corporate identity: `O=Hsae, L=Chengdu` — a real automotive-electronics group's name on a code-signing cert |
| S12 | Nov | `libpayload.so` + a 15 MB asset named **`onnx_model.bin`** ← the best part |

One account. Eight signing identities. A weekly release cadence. This isn't a one-off leak — it's a release pipeline.

## 5. The 15 MB "AI model" was the trojan all along

The newest series (S12, four builds, Nov 16–27) ships `assets/onnx_model.bin` — a 15 MB file with a name that tells any analyst *exactly* what to think: this is a machine-learning model, probably on-device input capture, move along.

**It isn't a model.**

It's a **32-byte repeating-XOR-wrapped copy of the `com.veltrix.documents` trojan** — the same stage-3 banking trojan my sample ships.

The wrap fell to a classical repeating-XOR trick: the wrapped APK has large zero-padded regions, and in those regions the ciphertext *is* the keystream itself. Self-XOR the file at distance 32 and 99.5% of the bytes go to zero; one of the 32 rotations yields a clean `PK\x03\x04` ZIP header. The key — `Xq7mK2pR8nF4wT1vL6sE3hB9cY5dA0jZ` — sits **in the file**, repeated ~1,700 times per asset. (Yes, really.)

Decrypted, the nested APK is:

- Kotlin, Gradle-built, four DEX files, Firebase + FCM + Firestore + gRPC + Room + WorkManager
- signed with **`CN=editor`** — the same long-lived production key as the S7/S8 era
- package **`com.veltrix.documents`**, with a component tree *identical* to my sample's stage 3: `CardPaymentActivity`, `UpIPinActivity`, `SmsReceiver`, `MyNotificationListener`, `PanelMessagingService`, `BootReceiver`…
- different DEX hashes — **the same codebase, rebuilt per build**, with fresh C2/config baked in each time

And the inner strings hand over the infrastructure: the same `ghostx-panel` Firebase project as my sample, **plus a REST C2 that no public report had named — `https://nexus-panel.in/api/`** — and the exact government page the trojan clones: `echallan.parivahan.gov.in/index/accused-challan`.

Two consequences. First: my "S10" sample and the "S12" ONNX line are **one production line sharing a control plane** — the series split is packaging, not organization. Second: when public reporting described the newest variant as carrying an "ONNX model", that description is consistent with having looked at the *filename*. In these four builds, the "ML" is a costume. (Honest caveat: a genuine ML payload may exist in variants I don't have — that's the limit of what this corpus can say.)

Why wrap it at all? A 15 MB blob named like a model raises the cost of manual inspection, gives the dropper a plausible "load a model" code path, and keeps the final trojan **prebuilt inside the dropper** — no extra download, no extra network hop to catch.

## 6. The control plane — and its afterlife

Passive checks on the C2 infrastructure, all run Nov 28, 2026:

| Endpoint | Role | Status |
|---|---|---|
| `ghostx-panel-default-rtdb.firebaseio.com` | RTDB C2 (sample + S12) | **Disabled by the owner — HTTP 423** |
| `nexus-panel.in/api/` | REST C2 (new, from S12) | **NXDOMAIN + registrar clientHold** — suspended. Registered Dec 20, 2025 via Hostinger on Cloudflare nameservers. A textbook disposable-C2 lifecycle |
| `api.cloudsettle.org` | REST C2 (successor line) | **Live behind Cloudflare**, TLS renewed Nov 15 — actively maintained |
| `4u7.tk`, `f.cf`, `o.cf`, `k.cf`, `5.tk`, `7.me` | Free-TLD fallbacks in payloads | 6 of 8 NXDOMAIN — one-time C2s, as expected |
| `z.ml` | Free-TLD fallback | Live behind Cloudflare (passive check only — not visited) |

There's also a **Telegram bot registry** (device registration + operator feed) tied to the family — its tokens were already published in earlier reporting.

And the architecture explains the pattern: APKs ship with **`example.com` placeholder C2 slots**, and the real endpoints are injected at runtime via Firebase Remote Config / FCM push. A static scan of any single APK will never show you the live C2. That's not an oversight. It's the design.

## 7. The wider net

This account is one node in a much larger operation that the industry tracks under several names:

- **GhostBat / GhostGrab** — the Android implant family, first identified in Oct 2025 (Cyble), resurfaced with 40+ samples. Even earlier public reports (Seqrite/Quick Heal, Apr–May 2025) predate this GitHub account by a year.
- **GhostX** — Cyble's name for the operator ecosystem: phishing infra + a Firebase admin/user backend (a possible MaaS-style panel) + distribution.
- **CyberDakait** — Group-IB's name for the broader cluster: **seven** Android trojan families plus a cryptojacking dropper, coordinated smishing/vishing since ~Jan 2025, impersonating **11 banks and 2 government programs** — **17,960 compromised devices**, **7.6 million intercepted SMS messages**, $30,500+ in documented individual victim losses.
- **NexusRoute** — CYFIRMA's Dec 2025 name for the same mParivahan/e-Challan operation: GitHub + GitHub Pages distribution, multi-stage loader with a JNI hand-off, the "NexGen mParivahan" branding. The `nexus-panel.in` domain pulled out of S12 matches that "Nexus" naming — suggestive, not proof. Names are cheap.
- **Government response is real**: via I4C-MHA, Google took down **174 Firebase databases** tied to Firebase-backed banking-malware families (GhostBat explicitly named) in October 2026.
- The newest public capability (Cyble, Oct 2026): **Ghost Overlay** — a transparent accessibility-service keypad drawn *over the real GPay/MobiKwik screens* to capture UPI PINs in-app, with a Firebase-driven target list of 60 payment apps.

One more number for scale: an independent researcher documented **641 compromised devices and 244 stolen UPI PINs** across just five mParivahan-related Firebase databases.

On attribution: no one — Cyble, Group-IB, or this analysis — names a nation-state or a group. The strongest geographic hint in the entire corpus is a code-signing certificate: `O=np, CN=np, L=Nanjing, Jiangsu`, valid to the year 3020, used across the core "np" line builds. A cert DN is not proof of anything by itself — but an operator who signs core builds with a home-city name, valid for *two centuries*, has made a choice worth noting.

## 8. What defenders can actually do

The boring truth: **signature-only detection loses here.** Eighty unique builds, eight signing identities, per-build AES key rotation. What works is *structure* — because the structure repeats:

I wrote **8 YARA rules** and validated them against the full 83-APK corpus (yara 4.6.0, Nov 28). One operational detail trips everyone up: **the campaign content is deflate-compressed inside the zips** — YARA on a raw `.apk` only sees stored bytes. So detection splits into two levels.

**Level 1 — the outer APK:**

| Rule | Confidence | Hits | What it catches |
|---|---|---|---|
| `ghostx_mangled_zip_entries` | high | 56/83 | Decoy zip entries nested under `AndroidManifest.xml/`, `classes.dex/` — a legitimate APK never has a slash after these |
| `ghostx_loader_libs` | triage | 47/83 | Known loader/packer `.so` names (renamed per build — keep it current) |
| `ghostx_placeholder_bot_token` | med | 27/83 | The *Telegram docs-example* bot token shipped in production builds. A developer artifact. Perfect. |
| `ghostx_sanaminfo_payload` | high | 11/83 | The internal `com.sanaminfo.payload` / `libpayload.so` lineage |

**Level 2 — extracted artifacts:**

| Rule | Hits | What it catches |
|---|---|---|
| `ghostx_s12_xored_onnx_asset` | 4/4 assets | The 32-byte campaign key, verbatim, inside `onnx_model.bin` |
| `ghostx_veltrix_documents_core` | 1/1 sample, 1/1 S12 | The trojan's component names in `classes3.dex` — the *same DEX slot* in both lines |
| `ghostx_c2_infra` | 1/1 + 1/1 | Firebase API key + FCM sender + RTDB host in stored zip members |

(And no — you can't YARA the zero-width-space app names or the per-build XOR keys; those live in compressed ARSC and rotated layers. `aapt dump badging | grep -P '\x{200B}'` and a period-32 triage script are the right tools. I chased the generic-XOR-detector idea and can show it's non-separable on this corpus — the campaign's own decoy entries produce the same 32-byte-aligned repeats. The details are in the rules file comments.)

**If one of these got installed on a phone:**

1. Uninstall it. If it won't uninstall, it took device-admin — revoke under *Settings → Security → Device admins* first.
2. Revoke everything it asked for: Install unknown apps, Notification access, Usage access, SMS, Phone, battery-optimization opt-out.
3. Dial `##21#` — check call forwarding is off. Check your bank/UPI apps for unauthorized registered-number changes.
4. **Rotate every credential that ever received an OTP on that phone** — banking, UPI, email, WhatsApp, Google. Assume the SMS and notification streams were read.
5. Call your bank's fraud line; review the last ~3 months of statements.
6. **Factory reset.** Malware of this class is not reliably removable by uninstall.
7. Report: forward the SMS and number to **1930** (India), your bank's fraud desk, and CERT-In.

## 9. IOCs

```
Outer APK (build #86, the sample)
  SHA-256  388985a9ce5f0847ca33708113860a3434bdf33a1bd93bc4dd8f35192fddb4c1
Stage-3 trojan (base.apk)
  SHA-256  7db938d614ff0b142f763e052b654da86bd260b1cf32cf0138ae8a95f7861164

Packages        com.ss5t.gf0b.y5pn (dropper host)
                com.veltrix.documents (trojan core, all lines)
                com.sanaminfo.payload (internal loader package)
C2              ghostx-panel-default-rtdb.firebaseio.com  (disabled 11/28)
                ghostx-panel.firebasestorage.app
                https://nexus-panel.in/api/               (new — suspended)
                api.cloudsettle.org                       (live, Cloudflare)
Firebase        project: ghostx-panel
                API key: AIzaSyB2eDre6O_WIEpCwek8Ff-vRb15m-oTAQc
                FCM sender: 1:407145950785:android:e80dffb1beeab689fea0c0
Distribution    github.com/hdvsbsja59-oss (84 repos — report via github.com/contact/report-abuse)
                raw.githubusercontent.com/hdvsbsja59-oss/*
                codeload.github.com/hdvsbsja59-oss/*
Commit author   hdvsbsja59-oss <hdvsbsja59@gmail.com> (public commit metadata)
Signing certs   AOSP debug (CN=Android) — sample
                CN=f24543784ec68b48, notBefore 2026-11-16 — base.apk
                O=np CN=np (Nanjing), valid to 3020 — "np" line
                CN=editor, valid to 2115 — current production key
S12 XOR key     5871376d4b327052386e4634775431764c367345336842396359356441306a5a
                (ASCII: Xq7mK2pR8nF4wT1vL6sE3hB9cY5dA0jZ)
Asset markers   VV0z60jb5ae2 (stage-2 DEX)
                Yb7czxDsLRaw6DOIOdhJL010gV70Yq53QPb4OcosLHIIVj (base.apk container)
                assets/onnx_model.bin (15,061,880 B, S12)
Trojan clones   https://echallan.parivahan.gov.in/index/accused-challan
```

The full 80-build hash + certificate inventory, and the validated YARA rules file, are available on request.

## 10. Method — and what I'm *not* claiming

- **Static only. Nothing was installed or executed.** Zip unpacking, AXML parsing, DEX disassembly, offline AES/XOR crypto, passive DNS/WHOIS/HTTP checks against the C2.
- Inner payloads of most series were **not** decrypted — every build rotates its keys, and I'm not reversing eighty AES-GCM chains for a blog post. For the S10 sample and the S12 line, the C2 picture is solid; for the rest, "C2 unknown" is the honest answer.
- "No public detection footprint" on the hashes I checked ≠ "undetected". The lookup path was specific; with a VirusTotal API key you can verify the five key hashes above.
- The "Nexus" name overlap is a naming observation, not an attribution link. The Hsae certificate is corporate impersonation in a signing DN, not proof of insider involvement. "MaaS" is a hypothesis from public reporting, not a confirmed business model.
- The GitHub repo searches are a snapshot from Nov 28, 2026. In this ecosystem, accounts appear and disappear weekly — companion burners (a `devt121` with 29 repos created Nov 18, nine days after this account's last build, and a literal `ghostx9494-hash`) keep the supply going when one gets taken down.

The factory took six months to rack up this many releases. It takes one takedown report to lose one node. That's the asymmetry to work: **report the account, block the URL patterns, and hunt the structure** — the mangled zips, the placeholder C2 slots, the zero-width names, the per-build certs — not the hashes.

*This is post #1 on this blog. If you want the YARA rules or the full 83-build inventory, say so in a comment or reach out.*
