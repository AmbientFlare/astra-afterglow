import type {JSX} from 'react';
import {useApp, useServer} from '../../app/context';
import {Await, Empty} from '../parts';
import {useLoad} from '../useLoad';

export function GenresPage(): JSX.Element {
  const app = useApp();
  const server = useServer();
  const loaded = useLoad(() => server.genres(), [server]);
  return (
    <>
      <h1>Genres</h1>
      <Await from={loaded}>
        {(genres) =>
          genres.length === 0 ? (
            <Empty>Your music has no genres marked. Everything is still under Albums.</Empty>
          ) : (
            <ul className="grid genres">
              {genres.map((genre) => (
                <li key={genre.id}>
                  <button type="button" onClick={() => app.go({name: 'albums', genre})}>
                    {genre.name}
                  </button>
                </li>
              ))}
            </ul>
          )
        }
      </Await>
    </>
  );
}
