import {
  describeDatabaseTarget,
  remoteDatabaseWarning,
} from './database-target';

describe('describeDatabaseTarget', () => {
  it.each([
    ['mongodb://localhost:27017/booking', 'localhost', false],
    ['mongodb://127.0.0.1:27018/booking_dev_local', '127.0.0.1', false],
    [
      'mongodb+srv://user:secret@bookingapp1.pfhj6su.mongodb.net/',
      'bookingapp1.pfhj6su.mongodb.net',
      true,
    ],
    ['mongodb://a:b@db.example.com:27017/x', 'db.example.com', true],
    [
      'mongodb://h1.example.com:27017,h2.example.com:27017/x',
      'h1.example.com',
      true,
    ],
  ])('%s -> host %s, remote %s', (uri, host, remote) => {
    expect(describeDatabaseTarget(uri)).toEqual({ host, remote });
  });

  it('never returns the credentials', () => {
    const target = describeDatabaseTarget(
      'mongodb+srv://user:supersecret@cluster.mongodb.net/',
    );
    expect(JSON.stringify(target)).not.toContain('supersecret');
    expect(JSON.stringify(target)).not.toContain('user:');
  });

  it('answers a local, empty target for something that is not a connection string', () => {
    expect(describeDatabaseTarget(undefined)).toEqual({
      host: '',
      remote: false,
    });
    expect(describeDatabaseTarget('no es una uri')).toEqual({
      host: '',
      remote: false,
    });
  });
});

describe('remoteDatabaseWarning', () => {
  const ATLAS = 'mongodb+srv://u:p@cluster.mongodb.net/';

  it('warns when a remote database is used outside production', () => {
    const warning = remoteDatabaseWarning(ATLAS, 'development');
    expect(warning).toContain('cluster.mongodb.net');
    expect(warning).toContain('start:local');
    expect(warning).not.toContain('u:p');
  });

  it('warns when NODE_ENV is not set at all', () => {
    expect(remoteDatabaseWarning(ATLAS, undefined)).not.toBeNull();
  });

  it('says nothing in production, where the remote database is the point', () => {
    expect(remoteDatabaseWarning(ATLAS, 'production')).toBeNull();
  });

  it('says nothing for a local database', () => {
    expect(
      remoteDatabaseWarning('mongodb://localhost:27017/booking', 'development'),
    ).toBeNull();
  });
});
