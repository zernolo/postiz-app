'use client';

import { useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useVariables } from '@gitroom/react/helpers/variable.context';

export const MaatSsoProvider = () => {
  const { maatSsoEnabled } = useVariables();
  const request = useFetch();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!maatSsoEnabled) return null;

  const start = async () => {
    setFailed(false);
    setBusy(true);
    try {
      const response = await request('/auth/maat-sso/start', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (!response.ok) throw new Error('SSO unavailable');
      const result = await response.json();
      window.location.assign(result.url);
    } catch {
      setBusy(false);
      setFailed(true);
    }
  };

  return (
    <div className="mb-[8px]">
      <button
        type="button"
        disabled={busy}
        onClick={start}
        className="w-full cursor-pointer bg-white h-[44px] rounded-[4px] flex justify-center items-center text-customColor16"
      >
        Accedi con MAAT Identity
      </button>
      {failed && <p role="alert">Accesso MAAT Identity non disponibile.</p>}
    </div>
  );
};
