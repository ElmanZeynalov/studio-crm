import {
  AuthenticationCreds,
  AuthenticationState,
  BufferJSON,
  initAuthCreds,
  SignalDataTypeMap,
} from '@whiskeysockets/baileys';
import { supabase } from './config';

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

    if (error || !data) return null;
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
      console.error('[authState] writeData error:', error.message);
    }
  };

  const removeData = async (key: string): Promise<void> => {
    await supabase.from('wa_auth_state').delete().eq('key', key);
  };

  const creds: AuthenticationCreds =
    ((await readData('creds')) as AuthenticationCreds | null) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const result: { [id: string]: SignalDataTypeMap[typeof type] } = {};
          await Promise.all(
            ids.map(async (id) => {
              const value = await readData(`${type}-${id}`);
              if (value) {
                result[id] = value as SignalDataTypeMap[typeof type];
              }
            })
          );
          return result;
        },
        set: async (data) => {
          const tasks: Promise<void>[] = [];
          for (const category in data) {
            const categoryData = data[category as keyof typeof data];
            if (!categoryData) continue;
            for (const id in categoryData) {
              const value = categoryData[id];
              const key = `${category}-${id}`;
              tasks.push(value ? writeData(key, value) : removeData(key));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: () => writeData('creds', creds),
    clearState: async () => {
      await supabase.from('wa_auth_state').delete().neq('key', '');
    },
  };
}
