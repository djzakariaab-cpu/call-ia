import { useId, useMemo } from 'react';
import { allTimezones } from '../lib/timezones';

/** Timezone field with every IANA zone as a suggestion (type a city to filter). */
const TimezoneInput = ({ value, onChange }: { value: string; onChange: (tz: string) => void }) => {
  const id = useId();
  const zones = useMemo(allTimezones, []);
  return (
    <>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        list={id}
        className="input-glass text-sm"
        placeholder="Europe/London"
      />
      <datalist id={id}>
        {zones.map((z) => (
          <option key={z} value={z} />
        ))}
      </datalist>
    </>
  );
};

export default TimezoneInput;
