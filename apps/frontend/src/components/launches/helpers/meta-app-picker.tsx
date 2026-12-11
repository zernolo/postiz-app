'use client';

import { useState } from 'react';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { Button } from '@gitroom/react/form/button';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

type AppChoice = { key: string; name: string };
export const supportsMetaApps = (identifier: string) =>
  identifier === 'facebook' || identifier === 'instagram';

function MetaAppPicker({ apps, current, onChoose, onCancel }: {
  apps: AppChoice[];
  current?: string | null;
  onChoose: (key: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [selected, setSelected] = useState(
    apps.some((app) => app.key === current) ? current! : apps[0].key
  );
  return (
    <div className="flex flex-col gap-[16px]">
      {current !== undefined && (
        <p>{t('meta_app_reauthorize', 'Authorize the same social account with the selected application. Existing posts and settings will be kept.')}</p>
      )}
      <label className="flex flex-col gap-[8px]">
        {t('meta_application', 'Meta application')}
        <select className="border border-tableBorder bg-newBgColorInner rounded p-[10px]"
          value={selected} onChange={(event) => setSelected(event.target.value)}>
          {apps.map((app) => <option key={app.key} value={app.key}>{app.name}</option>)}
        </select>
      </label>
      <div className="flex gap-[10px] justify-end">
        <Button secondary onClick={onCancel}>{t('cancel', 'Cancel')}</Button>
        <Button onClick={() => onChoose(selected)}>{t('continue', 'Continue')}</Button>
      </div>
    </div>
  );
}

export function useMetaAppPicker() {
  const fetch = useFetch();
  const modal = useModals();
  const toast = useToaster();
  const t = useT();
  return async (current?: string | null): Promise<string | undefined> => {
    try {
      const response = await fetch('/integrations/meta-apps');
      if (!response.ok) throw new Error();
      const apps: AppChoice[] = await response.json();
      if (!Array.isArray(apps) || !apps.length) throw new Error();
      if (apps.length === 1 && current === undefined) return apps[0].key;
      return new Promise((resolve) => {
        modal.openModal({
          title: t('meta_application', 'Meta application'),
          withCloseButton: true,
          onClose: () => resolve(undefined),
          children: (close) => <MetaAppPicker apps={apps} current={current}
            onChoose={(key) => { resolve(key); close(); }}
            onCancel={() => { resolve(undefined); close(); }} />,
        });
      });
    } catch {
      toast.show(t('meta_apps_unavailable', 'Meta applications could not be loaded'), 'warning');
      return undefined;
    }
  };
}
