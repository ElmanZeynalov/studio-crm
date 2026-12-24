import type {
  AuthenticationCreds,
  AuthenticationState,
  SignalDataTypeMap,
} from '@whiskeysockets/baileys';
import { BufferJSON, initAuthCreds } from '@whiskeysockets/baileys';
import { supabase } from './config.js';

/**
 * Baileys WhatsApp sessiya məlumatlarını Supabase `wa_auth_state` cədvəlində saxlayır.
 * Beləliklə pulsuz VPS konteyneri yenidən başlasa belə QR kod bağlantısı itmir.
 */
export async function useSupabaseAuthState(): Promise<{
  state: AuthenticationState;
  saveCreds: () => Promise<void>;
  clearState: () => Promise<void>;
}> {
  const readData = async (key: string): Promise<unknown | null> => {
    const { data, error } = await supabase
      .from('wa_auth_state')
      .select('value')
      .eq('key', key)
      .maybeSingle();

    if (error) {
      console.error('[authState] readData error:', key, error.message);
      return null;
    }
    if (!data) return null;
    return JSON.parse(JSON.stringify(data.value), BufferJSON.reviver);
  };

  const writeData = async (key: string, value: unknown): Promise<void> => {
    const serialized = JSON.parse(JSON.stringify(value, BufferJSON.replacer));
    const { error } = await supabase
      .from('wa_auth_state')
      .upsert(
        { key, value: serialized, updated_at: new Date().toISOString() },
        { onConflict: 'key' }
      );
    if (error) {
      console.error('[authState] writeData error:', key, error.message);
    }
  };

  const creds: AuthenticationCreds =
    ((await readData('creds')) as AuthenticationCreds | null) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const result: { [id: string]: SignalDataTypeMap[typeof type] } = {};
          if (ids.length === 0) return result;
          const dbKeys = ids.map((id) => `${type}-${id}`);
          const { data, error } = await supabase
            .from('wa_auth_state')
            .select('key, value')
            .in('key', dbKeys);
          if (error) {
            console.error('[authState] keys.get error:', type, error.message);
            return result;
          }
          const prefix = `${type}-`;
          for (const row of data || []) {
            const id = String(row.key).slice(prefix.length);
            result[id] = JSON.parse(
              JSON.stringify(row.value),
              BufferJSON.reviver
            ) as SignalDataTypeMap[typeof type];
          }
          return result;
        },
        set: async (data) => {
          const nowIso = new Date().toISOString();
          const toUpsert: { key: string; value: unknown; updated_at: string }[] = [];
          const toDelete: string[] = [];
          for (const category in data) {
            const categoryData = data[category as keyof typeof data];
            if (!categoryData) continue;
            for (const id in categoryData) {
              const value = categoryData[id];
              const key = `${category}-${id}`;
              if (value) {
                toUpsert.push({
                  key,
                  value: JSON.parse(JSON.stringify(value, BufferJSON.replacer)),
                  updated_at: nowIso,
                });
              } else {
                toDelete.push(key);
              }
            }
          }
          if (toUpsert.length > 0) {
            const { error } = await supabase
              .from('wa_auth_state')
              .upsert(toUpsert, { onConflict: 'key' });
            if (error) {
              console.error('[authState] keys.set upsert error:', error.message);
            }
          }
          if (toDelete.length > 0) {
            const { error } = await supabase
              .from('wa_auth_state')
              .delete()
              .in('key', toDelete);
            if (error) {
              console.error('[authState] keys.set delete error:', error.message);
            }
          }
        },
      },
    },
    saveCreds: () => writeData('creds', creds),
    clearState: async () => {
      await supabase.from('wa_auth_state').delete().neq('key', '');
    },
  };
}
