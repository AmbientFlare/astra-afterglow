import {useEffect, useState, type JSX} from 'react';
import {useApp} from '../app/context';
import {askForSpeakers, canPickSpeakers, namedSpeakers, type Speaker} from '../sound/speakers';
import {useStore} from '../store/useStore';
import {Choice} from './Choice';

/** The speakers this computer has, once the browser is willing to name them. */
function useSpeakers(): {can: boolean; speakers: Speaker[]; ask: JSX.Element} {
  const can = canPickSpeakers();
  const [speakers, setSpeakers] = useState<Speaker[]>([]);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    if (!can) return;
    const {mediaDevices} = navigator;
    let live = true;
    const read = (): void => {
      namedSpeakers(mediaDevices).then((all) => live && setSpeakers(all), () => undefined);
    };
    read();
    mediaDevices.addEventListener('devicechange', read);
    return () => {
      live = false;
      mediaDevices.removeEventListener('devicechange', read);
    };
  }, [can]);

  const ask = async (): Promise<void> => {
    try {
      setSpeakers(await askForSpeakers(navigator.mediaDevices));
      setProblem('');
    } catch {
      setProblem("The browser did not show them. Pick the speakers in this computer's sound settings instead.");
    }
  };
  return {
    can,
    speakers,
    ask: (
      <>
        <div className="actions">
          <button type="button" onClick={() => void ask()}>
            Pick the speakers
          </button>
        </div>
        <p className="detail">
          The browser asks for the microphone before it names your speakers. Astra Afterglow never listens or records.
        </p>
        {problem !== '' && <p role="alert">{problem}</p>}
      </>
    ),
  };
}

/** Which speakers play the music, the PA for example. */
export function SpeakerChoice(): JSX.Element | null {
  const app = useApp();
  const {outputId} = useStore(app.settings);
  const {can, speakers, ask} = useSpeakers();
  if (!can) return null;
  if (speakers.length === 0) return ask;
  const from: Record<string, string> = {'': "The computer's normal ones"};
  for (const one of speakers) from[one.id] = one.name;
  if (!(outputId in from)) from[outputId] = 'The ones you picked (not connected)';
  return <Choice label="Speakers" value={outputId} from={from} pick={(to) => app.settings.set({outputId: to})} />;
}

/** Where the headphones of the DJ are: on the DJ deck itself, or another sound output. */
export function PhonesChoice(): JSX.Element {
  const app = useApp();
  const {phonesId} = useStore(app.settings);
  const {can, speakers, ask} = useSpeakers();
  const from: Record<string, string> = {'': 'No headphones', deck: 'On my DJ deck (outputs 3 and 4)'};
  for (const one of speakers) from[one.id] = one.name;
  if (!(phonesId in from)) from[phonesId] = 'The ones you picked';
  return (
    <>
      <Choice label="Where they are" value={phonesId} from={from} pick={(to) => app.settings.set({phonesId: to})} />
      {can && speakers.length === 0 && ask}
      <p className="detail">Use a cable. Bluetooth headphones come too late to mix by ear.</p>
    </>
  );
}
