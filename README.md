# Lazer Studio CRM & Avtomatlaşdırma (iPhone PWA + 24/7 Gateway)

Tək işləyən lazer epilyasiya mütəxəssisi üçün hazırlanmış iPhone-əsaslı PWA sistemi:
- **Müştəri sinxronizasiyası (2-tərəfli):** `M1234 Ad Soyad` formatlı kontaktlar iPhone-dan (iCloud CardDAV və ya Apple Shortcuts / `.vcf`) avtomatik gəlir, platformada edilən dəyişiklik isə telefon kontaktına geri yazılır.
- **14 günlük korreksiya izləmə:** Əsas seansdan sonra avtomatik geri sayım, **10-cu gün** və **13-cü gün** WhatsApp xatırlatmaları (müştəri korreksiyaya gəldikdə qalan xatırlatma avtomatik ləğv olur).
- **Nahiyə & Qiymət kalkulyatoru (AZN):** Nahiyələr seçildikdə qiymət avtomatik toplanır, amma hər seansda əl ilə dəyişdirilə bilir.
- **Apple Calendar inteqrasiyası:** Canlı `webcal://...ics` abunəliyi + 1 toxunuşlu `.ics` əlavəsi.
- **WhatsApp QR Gateway:** Mövcud nömrə ilə QR bağlantı, anti-ban gecikməli (20–45 san) toplu mesaj növbəsi.

---

## Pulsuz Bulud Yerləşdirmə Planı (\$0/ay)

| Komponent | Servis | Ödəniş |
|---|---|---|
| **PWA Frontend + API** (`web/`) | **Vercel** (Hobby Plan) | \$0/ay |
| **PostgreSQL Baza** (`supabase/`) | **Supabase** (Free Tier) | \$0/ay |
| **24/7 WhatsApp + iCloud Worker** (`gateway/`) | **Oracle Cloud Always Free** (Ampere A1 / AMD Micro VM) və ya **Google Cloud `e2-micro` Always Free** | \$0/ay |

> **Niyə Render Free yox?** Render-in pulsuz planı 15 dəqiqə trafik olmayanda serveri yatızdırır və WhatsApp QR bağlantısı kəsilir. **Oracle Cloud Always Free** (və ya GCP `e2-micro`) 24/7 fasiləsiz işləyir. Üstəlik WhatsApp sessiyası (`wa_auth_state`) Supabase bazasında saxlanılır — konteyner yenidən başlasa belə QR kod itmir!

---

## Quraşdırma Addımları

### 1. Supabase Bazasının Qurulması
1. [supabase.com](https://supabase.com) üzərində yeni pulsuz layihə yaradın.
2. **SQL Editor** bölməsinə keçib `supabase/001_initial_schema.sql` faylının məzmununu icra edin.
3. **Project Settings → API** bölməsindən `Project URL` və `service_role` açarını götürün.

### 2. PWA Frontend (`web/`) — Lokal və ya Vercel
```bash
cd web
cp .env.example .env.local
# .env.local faylında SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, APP_PIN və GATEWAY_URL doldurun
npm install
npm run dev
```
Vercel-də deploy edərkən **Root Directory** olaraq `web` seçin və eyni env dəyişənlərini əlavə edin.

### 3. 24/7 Gateway (`gateway/`) — Oracle Cloud Free VPS
1. Oracle Cloud Always Free (Ubuntu 22.04/24.04) VM yaradın və Docker quraşdırın.
2. `gateway/` qovluğunu serverə kopyalayın:
```bash
cd gateway
cp .env.example .env
# .env faylını Supabase və GATEWAY_SECRET ilə doldurun
docker compose up -d --build
```
3. Port `4000`-i HTTPS (məs. Caddy / Nginx / Cloudflare Tunnel) ilə açın və URL-i `web`-in `GATEWAY_URL` dəyişəninə yazın.

### 4. iPhone-da Quraşdırma (3 Dəqiqəlik Birdəfəlik Ayar)
1. **Ana ekrana əlavə et:** iPhone Safari-də saytı açın → *Share → Add to Home Screen*.
2. **iCloud Kontakt 2-tərəfli sinxron:**
   - [account.apple.com](https://account.apple.com) → *Sign-In and Security → App-Specific Passwords* bölməsindən yeni şifrə yaradın.
   - Tətbiqdə **Ayarlar → iCloud Kontakt Sinxronu** bölməsinə Apple ID və App-Specific Password-u daxil edin.
   - *(Alternativ olaraq Ayarlardakı Apple Shortcuts linki və ya `.vcf` importu da işləyir.)*
3. **Apple Calendar:** **Ayarlar → Apple Calendar** bölməsindən abunə linkini kopyalayıb iPhone *Settings → Calendar → Accounts → Add Subscribed Calendar* yerinə yapışdırın.
4. **WhatsApp QR:** **Ayarlar → WhatsApp QR** bölməsində görünən QR kodu iPhone-dakı WhatsApp → *Linked Devices* ilə skan edin.
