'use client';

import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { suggestNextClientCode } from '@/lib/sessionHelpers';
import { Client } from '@/lib/types';

interface NewClientSheetProps {
  open: boolean;
  clients: Client[];
  onClose: () => void;
  onCreated: (client: Client) => void;
}

function NewClientForm({
  clients,
  onClose,
  onCreated,
}: Omit<NewClientSheetProps, 'open'>) {
  const [code, setCode] = useState(() => suggestNextClientCode(clients));
  const [fullName, setFullName] = useState('');
  const [organization, setOrganization] = useState('');
  const [phone, setPhone] = useState('+994');
  const [notes, setNotes] = useState('');
  const [pushToContact, setPushToContact] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await fetch('/api/clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          full_name: fullName.trim(),
          organization: organization.trim(),
          phone: phone.trim(),
          notes: notes.trim(),
          pushToContact,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Müştəri əlavə edilmədi');
        return;
      }
      onCreated(data.client);
      onClose();
    } catch {
      setError('Şəbəkə xətası');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <div>
          <label className="block text-[13px] font-semibold text-[#17201C] mb-1">M-Kod</label>
          <input
            type="text"
            required
            pattern="^M\d+.*"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="M1234"
            className="w-full px-3.5 py-2.5 rounded-2xl bg-white border border-[#E8E2D9] font-mono font-semibold text-sm focus:outline-none focus:border-[#1E2925]"
          />
        </div>
        <div className="col-span-2">
          <label className="block text-[13px] font-semibold text-[#17201C] mb-1">Ad Soyad</label>
          <input
            type="text"
            autoFocus
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Aysel Əliyeva"
            className="w-full px-3.5 py-2.5 rounded-2xl bg-white border border-[#E8E2D9] text-sm focus:outline-none focus:border-[#1E2925]"
          />
        </div>
      </div>

      <div>
        <label className="block text-[13px] font-semibold text-[#17201C] mb-1">
          Telefon nömrəsi
        </label>
        <input
          type="tel"
          required
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="+994501234567"
          className="w-full px-3.5 py-2.5 rounded-2xl bg-white border border-[#E8E2D9] font-mono text-sm focus:outline-none focus:border-[#1E2925]"
        />
      </div>

      <div>
        <label className="block text-[13px] font-semibold text-[#17201C] mb-1">
          Təşkilat / Şirkət (Organization)
        </label>
        <input
          type="text"
          value={organization}
          onChange={(e) => setOrganization(e.target.value)}
          placeholder="İstəyə bağlı (iPhone Contacts Organization)"
          className="w-full px-3.5 py-2.5 rounded-2xl bg-white border border-[#E8E2D9] text-sm focus:outline-none focus:border-[#1E2925]"
        />
      </div>

      <div>
        <label className="block text-[13px] font-semibold text-[#17201C] mb-1">
          Qeyd (istəyə bağlı)
        </label>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Dəri həssaslığı və s."
          className="w-full px-3.5 py-2.5 rounded-2xl bg-white border border-[#E8E2D9] text-sm focus:outline-none focus:border-[#1E2925]"
        />
      </div>

      <label className="flex items-center gap-3 p-3 rounded-2xl bg-white border border-[#E8E2D9] cursor-pointer">
        <input
          type="checkbox"
          checked={pushToContact}
          onChange={(e) => setPushToContact(e.target.checked)}
          className="w-5 h-5 accent-[#1E2925] rounded"
        />
        <span className="text-xs text-[#17201C]">
          iPhone Contacts-a da avtomatik əlavə edilsin (iCloud sinxron aktivdirsə)
        </span>
      </label>

      {error && <p className="text-sm text-rose-600 font-medium">{error}</p>}

      <button
        type="submit"
        disabled={saving}
        className="w-full py-3.5 rounded-2xl bg-[#1E2925] text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
      >
        <UserPlus className="w-4 h-4 text-[#E8C7A1]" />
        {saving ? 'Yadda saxlanılır...' : 'Müştərini Əlavə Et'}
      </button>
    </form>
  );
}

export function NewClientSheet({ open, clients, onClose, onCreated }: NewClientSheetProps) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Yeni Müştəri"
      subtitle="Növbəti M-kod avtomatik təklif olunur"
    >
      {open && (
        <NewClientForm
          key={`new-client-${clients.length}`}
          clients={clients}
          onClose={onClose}
          onCreated={onCreated}
        />
      )}
    </BottomSheet>
  );
}
