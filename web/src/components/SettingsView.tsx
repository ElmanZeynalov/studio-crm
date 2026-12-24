'use client';

import { useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  Cloud,
  Copy,
  Download,
  LogOut,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { AppSettings, Zone } from '@/lib/types';

interface SettingsViewProps {
  zones: Zone[];
  settings: AppSettings;
  gatewayConfigured: boolean;
  supabaseConfigured: boolean;
  onRefreshAll: () => Promise<void>;
}

export function SettingsView({
  zones,
  settings,
  gatewayConfigured,
  supabaseConfigured,
  onRefreshAll,
}: SettingsViewProps) {
  const [salonName, setSalonName] = useState(settings.salon_name);
  const [day10Tpl, setDay10Tpl] = useState(settings.day10_template);
  const [day13Tpl, setDay13Tpl] = useState(settings.day13_template);
  const [preSessionTpl, setPreSessionTpl] = useState(
    settings.pre_session_template ||
      'Salam, {{ad}}! Sabah saat {{saat}}-da lazer epilyasiya seansınız var. Sizi gözləyirik.'
  );
  const [autoSend, setAutoSend] = useState(settings.auto_send_reminders);
  const [sendHour, setSendHour] = useState(settings.reminder_send_hour);
  const [appleId, setAppleId] = useState(settings.icloud_apple_id || '');
  const [appPassword, setAppPassword] = useState(
    settings.icloud_app_password_set ? '***' : ''
  );

  const [newZoneName, setNewZoneName] = useState('');
  const [newZonePrice, setNewZonePrice] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [migratingOrg, setMigratingOrg] = useState(false);
  const [confirmMigrate, setConfirmMigrate] = useState(false);
  const [migrationStatus, setMigrationStatus] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (
      !gatewayConfigured ||
      (settings.wa_status !== 'qr_ready' && settings.wa_status !== 'connecting')
    ) {
      return;
    }
    const timer = setInterval(() => {
      void onRefreshAll();
    }, 3000);
    return () => clearInterval(timer);
  }, [gatewayConfigured, settings.wa_status, onRefreshAll]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const host = typeof window !== 'undefined' ? window.location.host : '';
  const webcalUrl = origin
    ? `${window.location.protocol === 'https:' ? 'webcal:' : 'http:'}//${host}/api/calendar/${settings.calendar_token}.ics`
    : '';
  const shortcutApiUrl = origin ? `${origin}/api/contacts/sync` : '';

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setNotice('');
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          salon_name: salonName,
          day10_template: day10Tpl,
          day13_template: day13Tpl,
          pre_session_template: preSessionTpl,
          auto_send_reminders: autoSend,
          reminder_send_hour: Number(sendHour),
          icloud_apple_id: appleId.trim() || null,
          icloud_app_password: appPassword.trim() || null,
        }),
      });
      if (res.ok) {
        setNotice('Ayarlar yadda saxlanıldı.');
        await onRefreshAll();
      }
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddZone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newZoneName.trim()) return;
    const res = await fetch('/api/zones', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newZoneName.trim(),
        default_price: Number(newZonePrice || 0),
      }),
    });
    if (res.ok) {
      setNewZoneName('');
      setNewZonePrice('');
      await onRefreshAll();
    }
  };

  const handleZonePriceChange = async (zone: Zone, nextPrice: number) => {
    await fetch(`/api/zones/${zone.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ default_price: nextPrice }),
    });
    await onRefreshAll();
  };

  const handleDeleteZone = async (id: string) => {
    await fetch(`/api/zones/${id}`, { method: 'DELETE' });
    await onRefreshAll();
  };

  const handleWaAction = async (action: 'reconnect' | 'logout') => {
    await fetch('/api/whatsapp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    setTimeout(() => void onRefreshAll(), 1500);
  };

  const handleIcloudNow = async () => {
    setNotice('');
    const res = await fetch('/api/contacts/icloud', { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      setNotice(`iCloud sinxron tamamlandı: ${data.pulled || 0} gəldi, ${data.pushed || 0} yazıldı.`);
      await onRefreshAll();
    } else {
      setNotice(data.error || 'iCloud sinxron xətası');
    }
  };

  const handleMigrateMCodeToOrg = async () => {
    setConfirmMigrate(false);
    setMigratingOrg(true);
    setNotice('');
    let totalMigrated = 0;
    let totalFoundFirst = 0;
    const allErrors: string[] = [];

    try {
      for (let round = 0; round < 35; round++) {
        setMigrationStatus(
          totalFoundFirst > 0
            ? `Köçürülür: ${totalMigrated} tamamlandı...`
            : 'iPhone iCloud kontaktları analiz edilir...'
        );
        const res = await fetch('/api/contacts/icloud', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'migrate_m_to_org', limit: 30 }),
        });
        const data = await res.json();
        if (!res.ok) {
          setNotice(data.error || 'Köçürmə xətası');
          break;
        }
        if (round === 0) totalFoundFirst = data.totalFound || 0;
        totalMigrated += data.migrated || 0;
        if (Array.isArray(data.errors) && data.errors.length > 0) {
          allErrors.push(...data.errors);
        }
        setMigrationStatus(
          `Köçürülür: ${totalMigrated} tamamlandı • Qalan: ${data.remaining || 0}`
        );
        if (data.done || (data.migrated === 0 && (data.remaining || 0) === 0)) {
          break;
        }
        if (data.migrated === 0 && (data.errors?.length || 0) > 0) {
          break;
        }
      }

      setNotice(
        allErrors.length > 0
          ? `Köçürmə bitdi: ${totalMigrated} kontakt yeniləndi, ${allErrors.length} xəta (${allErrors.slice(0, 3).join(', ')})`
          : `Tamamlandı! ${totalMigrated} kontaktda M-Kod Ad hissədən silinib Organization-a yazıldı.`
      );
      await onRefreshAll();
    } catch {
      setNotice('Köçürmə zamanı şəbəkə xətası');
    } finally {
      setMigratingOrg(false);
      setMigrationStatus('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#17201C]">Ayarlar</h1>
          <p className="text-xs text-[#646E68]">
            {supabaseConfigured ? 'Supabase Bulud Baza' : 'Lokal Demo Rejimi'} •{' '}
            {gatewayConfigured ? 'Gateway Qoşuludur' : 'Gateway Qoşulmayıb'}
          </p>
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-2xl bg-[#E9EFEA] text-[#1E2925] text-xs font-medium border border-[#CFE0D4]">
          {notice}
        </div>
      )}

      {/* 1. WhatsApp QR Gateway */}
      <section className="p-4 rounded-2xl bg-white border border-[#E8E2D9] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-[#17201C] flex items-center gap-2">
            <QrCode className="w-4 h-4 text-[#B88655]" />
            WhatsApp QR Gateway
          </h2>
          <span
            className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
              settings.wa_status === 'connected'
                ? 'bg-emerald-50 text-emerald-700'
                : settings.wa_status === 'qr_ready' || settings.wa_status === 'connecting'
                ? 'bg-amber-50 text-amber-800'
                : 'bg-[#F3EFE9] text-[#646E68]'
            }`}
          >
            {settings.wa_status === 'connected'
              ? `Qoşulub (${settings.wa_phone || 'Aktiv'})`
              : settings.wa_status === 'qr_ready'
              ? 'QR Skan Gözləyir'
              : settings.wa_status === 'connecting'
              ? 'Qoşulur...'
              : 'Qoşulmayıb'}
          </span>
        </div>

        {!gatewayConfigured ? (
          <p className="text-xs text-[#646E68]">
            24/7 Gateway hələ qoşulmayıb. `GATEWAY_URL` təyin etdikdən sonra QR kod burada
            görünəcək.
          </p>
        ) : (
          <div className="space-y-3">
            {settings.wa_qr && settings.wa_status === 'qr_ready' && (
              <div className="flex flex-col items-center p-4 bg-[#FAF8F5] rounded-2xl border border-[#E8E2D9]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={settings.wa_qr} alt="WhatsApp QR" className="w-52 h-52 rounded-xl" />
                <p className="text-xs text-[#646E68] mt-2 text-center">
                  iPhone WhatsApp → Settings → Linked Devices → Link a Device ilə skan edin
                </p>
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleWaAction('reconnect')}
                className="flex-1 py-2.5 rounded-xl bg-[#F3EFE9] text-[#17201C] text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Yenidən Qoş
              </button>
              <button
                type="button"
                onClick={() => handleWaAction('logout')}
                className="py-2.5 px-4 rounded-xl bg-rose-50 text-rose-700 text-xs font-semibold flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" /> Çıxış
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 2. Nahiyələr və Standart Qiymətlər */}
      <section className="p-4 rounded-2xl bg-white border border-[#E8E2D9] space-y-3">
        <h2 className="text-[15px] font-bold text-[#17201C]">
          Bədən Nahiyələri və Qiymətlər (AZN)
        </h2>

        <div className="divide-y divide-[#F3EFE9]">
          {zones.map((zone) => (
            <div key={zone.id} className="py-2.5 flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-[#17201C] flex-1">{zone.name}</span>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  defaultValue={Number(zone.default_price)}
                  onBlur={(e) => {
                    const v = Number(e.target.value);
                    if (v !== Number(zone.default_price)) {
                      void handleZonePriceChange(zone, v);
                    }
                  }}
                  className="w-20 px-2.5 py-1.5 rounded-xl border border-[#E8E2D9] text-right font-mono text-sm font-semibold min-block-size-0"
                />
                <span className="text-xs text-[#646E68]">₼</span>
                <button
                  type="button"
                  onClick={() => handleDeleteZone(zone.id)}
                  aria-label="Sil"
                  className="p-1.5 text-rose-600 rounded-lg hover:bg-rose-50 min-block-size-0 min-inline-size-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={handleAddZone} className="flex gap-2 pt-2">
          <input
            type="text"
            value={newZoneName}
            onChange={(e) => setNewZoneName(e.target.value)}
            placeholder="Yeni nahiyə (məs: Boyun)"
            className="flex-1 px-3 py-2 rounded-xl border border-[#E8E2D9] text-xs"
          />
          <input
            type="number"
            value={newZonePrice}
            onChange={(e) => setNewZonePrice(e.target.value)}
            placeholder="AZN"
            className="w-20 px-3 py-2 rounded-xl border border-[#E8E2D9] text-xs font-mono"
          />
          <button
            type="submit"
            className="px-3.5 py-2 rounded-xl bg-[#1E2925] text-white text-xs font-semibold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> Əlavə
          </button>
        </form>
      </section>

      {/* 3. Şablonlar & iCloud 2-tərəfli sinxron */}
      <form
        onSubmit={handleSaveSettings}
        className="p-4 rounded-2xl bg-white border border-[#E8E2D9] space-y-4"
      >
        <h2 className="text-[15px] font-bold text-[#17201C] flex items-center gap-2">
          <Cloud className="w-4 h-4 text-[#B88655]" />
          Xatırlatmalar & iCloud Kontakt Sinxronu
        </h2>

        <div>
          <label className="block text-xs font-semibold text-[#646E68] mb-1">Salon Adı</label>
          <input
            type="text"
            value={salonName}
            onChange={(e) => setSalonName(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#E8E2D9] text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#646E68] mb-1">
            10-cu gün xatırlatma şablonu ({'{{ad}}'}, {'{{kod}}'})
          </label>
          <textarea
            rows={3}
            value={day10Tpl}
            onChange={(e) => setDay10Tpl(e.target.value)}
            className="w-full p-3 rounded-xl border border-[#E8E2D9] text-xs"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#646E68] mb-1">
            13-cü gün xatırlatma şablonu
          </label>
          <textarea
            rows={3}
            value={day13Tpl}
            onChange={(e) => setDay13Tpl(e.target.value)}
            className="w-full p-3 rounded-xl border border-[#E8E2D9] text-xs"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#646E68] mb-1">
            Seansdan 1 gün əvvəl şablon ({'{{ad}}'}, {'{{saat}}'})
          </label>
          <textarea
            rows={2}
            value={preSessionTpl}
            onChange={(e) => setPreSessionTpl(e.target.value)}
            className="w-full p-3 rounded-xl border border-[#E8E2D9] text-xs"
          />
        </div>

        <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#FAF8F5] border border-[#E8E2D9]">
          <div>
            <p className="text-xs font-semibold text-[#17201C]">
              Xatırlatmaları avtomatik göndər
            </p>
            <p className="text-[11px] text-[#646E68]">
              Bağlı olduqda &quot;Bu gün&quot; ekranında sizin təsdiqinizi gözləyir
            </p>
          </div>
          <input
            type="checkbox"
            checked={autoSend}
            onChange={(e) => setAutoSend(e.target.checked)}
            className="w-5 h-5 accent-[#1E2925]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#646E68] mb-1">
            Xatırlatma saatı (Bakı vaxtı)
          </label>
          <select
            value={sendHour}
            onChange={(e) => setSendHour(Number(e.target.value))}
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#E8E2D9] text-sm"
          >
            {[9, 10, 11, 12, 13, 14, 15, 16, 17, 18].map((h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, '0')}:00
              </option>
            ))}
          </select>
        </div>

        <hr className="border-[#F3EFE9]" />

        <div className="space-y-2.5">
          <p className="text-xs font-bold text-[#17201C]">
            iCloud 2-Tərəfli Kontakt Sinxronu (CardDAV)
          </p>
          <p className="text-[11px] text-[#646E68]">
            Apple ID və account.apple.com-dan alınan App-Specific Password daxil edildikdə,
            kontaktlar həm telefona gəlir, həm də redaktə telefona yazılır.
          </p>
          <input
            type="email"
            value={appleId}
            onChange={(e) => setAppleId(e.target.value)}
            placeholder="Apple ID (məs: adiniz@icloud.com)"
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#E8E2D9] text-xs"
          />
          <input
            type="password"
            value={appPassword}
            onChange={(e) => setAppPassword(e.target.value)}
            placeholder="App-Specific Password (xxxx-xxxx-xxxx-xxxx)"
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#E8E2D9] text-xs font-mono"
          />
          {settings.icloud_last_sync_at && (
            <p className="text-[11px] text-[#646E68]">
              Son sinxron:{' '}
              {new Date(settings.icloud_last_sync_at).toLocaleString('az-AZ', {
                timeZone: 'Asia/Baku',
              })}
            </p>
          )}
          <button
            type="button"
            disabled={migratingOrg}
            onClick={handleIcloudNow}
            className="w-full py-2.5 rounded-xl bg-[#F3EFE9] text-[#17201C] text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5" /> İndi iCloud Sinxron Et
          </button>

          <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#E8E2D9] space-y-2">
            <p className="text-[11px] font-semibold text-[#17201C]">
              M-Kodları Ad hissədən Organization-a köçür
            </p>
            <p className="text-[11px] text-[#646E68]">
              iPhone Contacts-da Ad hissədə yazılmış bütün <code>M...</code> kodlarını təmizləyib
              hər kontaktın <strong>Organization (Şirkət)</strong> sahəsinə keçirir.
            </p>
            {migrationStatus && (
              <p className="text-[11px] font-semibold text-[#8E6234]">{migrationStatus}</p>
            )}
            {confirmMigrate ? (
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11px] font-semibold text-[#8E6234]">
                  iPhone kontaktları yenilənsin?
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmMigrate(false)}
                    className="px-3 py-1.5 rounded-lg bg-white border border-[#E8E2D9] text-[11px] font-semibold min-block-size-0"
                  >
                    Ləğv et
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleMigrateMCodeToOrg()}
                    className="px-3 py-1.5 rounded-lg bg-[#1E2925] text-white text-[11px] font-semibold min-block-size-0"
                  >
                    Bəli, Köçür
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={migratingOrg}
                onClick={() => setConfirmMigrate(true)}
                className="w-full py-2 rounded-xl bg-[#FBF4EB] border border-[#EED9BF] text-[#8E6234] text-xs font-semibold disabled:opacity-50"
              >
                {migratingOrg ? 'Köçürülür...' : 'M-Kodları Organization-a Köçür'}
              </button>
            )}
          </div>
        </div>

        <button
          type="submit"
          disabled={savingSettings}
          className="w-full py-3 rounded-2xl bg-[#1E2925] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <Save className="w-4 h-4 text-[#E8C7A1]" />
          {savingSettings ? 'Yadda saxlanılır...' : 'Ayarları Yadda Saxla'}
        </button>
      </form>

      {/* 4. Apple Calendar & iPhone Shortcuts Quraşdırması */}
      <section className="p-4 rounded-2xl bg-white border border-[#E8E2D9] space-y-3">
        <h2 className="text-[15px] font-bold text-[#17201C] flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-[#B88655]" />
          iPhone Shortcuts & Apple Calendar
        </h2>

        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#17201C] flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5" /> Apple Calendar Abunə Linki
          </p>
          <div className="flex gap-2">
            <input
              readOnly
              value={webcalUrl}
              className="flex-1 px-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#E8E2D9] text-[11px] font-mono"
            />
            <button
              type="button"
              onClick={() => copyText('cal', webcalUrl)}
              className="px-3 py-2 rounded-xl bg-[#F3EFE9] text-xs font-semibold flex items-center gap-1"
            >
              {copiedKey === 'cal' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#17201C]">
            Apple Shortcuts Sync Endpoint & Token
          </p>
          <div className="flex gap-2">
            <input
              readOnly
              value={shortcutApiUrl}
              className="flex-1 px-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#E8E2D9] text-[11px] font-mono"
            />
            <button
              type="button"
              onClick={() => copyText('sc_url', shortcutApiUrl)}
              className="px-3 py-2 rounded-xl bg-[#F3EFE9] text-xs font-semibold flex items-center gap-1"
            >
              {copiedKey === 'sc_url' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
          <div className="flex gap-2">
            <input
              readOnly
              value={settings.shortcut_token}
              className="flex-1 px-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#E8E2D9] text-[11px] font-mono"
            />
            <button
              type="button"
              onClick={() => copyText('sc_tok', settings.shortcut_token)}
              className="px-3 py-2 rounded-xl bg-[#F3EFE9] text-xs font-semibold flex items-center gap-1"
            >
              {copiedKey === 'sc_tok' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </section>

      {/* 5. Ehtiyat Nüsxə (CSV / Excel Export) */}
      <section className="p-4 rounded-2xl bg-white border border-[#E8E2D9] space-y-2.5">
        <h2 className="text-[15px] font-bold text-[#17201C]">Məlumatların Ehtiyat Nüsxəsi</h2>
        <p className="text-xs text-[#646E68]">
          Bütün müştəriləri, seansları və AZN məbləğlərini Excel / Numbers üçün `.csv` faylı kimi
          yükləyin.
        </p>
        <a
          href="/api/export"
          download
          className="w-full py-3 rounded-2xl bg-[#F3EFE9] text-[#17201C] text-xs font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition"
        >
          <Download className="w-4 h-4 text-[#1E2925]" />
          CSV Backup Yüklə
        </a>
      </section>
    </div>
  );
}
