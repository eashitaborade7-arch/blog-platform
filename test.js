// End-to-end API test. Run with: npm test
process.env.DB_FILE = ':memory:';
const assert = require('assert');
const app = require('./server');

(async () => {
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (path, method = 'GET', body, token) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    const data = res.status === 204 ? null : await res.json();
    return { status: res.status, data };
  };
  const ok = (name) => console.log('  ✓', name);

  // register / login
  let r = await call('/auth/register', 'POST', { username: 'alice', email: 'a@x.com', password: 'secret1' });
  assert.equal(r.status, 201); const alice = r.data.token; ok('register alice');
  r = await call('/auth/register', 'POST', { username: 'bob', email: 'b@x.com', password: 'secret2' });
  const bob = r.data.token; ok('register bob');
  r = await call('/auth/register', 'POST', { username: 'alice', email: 'z@x.com', password: 'secret1' });
  assert.equal(r.status, 409); ok('duplicate username rejected');
  r = await call('/auth/register', 'POST', { username: 'x', email: 'bad', password: '1' });
  assert.equal(r.status, 400); ok('validation rejects bad input');
  r = await call('/auth/login', 'POST', { email: 'a@x.com', password: 'wrong' });
  assert.equal(r.status, 401); ok('wrong password rejected');
  r = await call('/auth/login', 'POST', { email: 'a@x.com', password: 'secret1' });
  assert.equal(r.status, 200); ok('login');
  r = await call('/auth/me', 'GET', null, alice);
  assert.equal(r.data.username, 'alice'); ok('/auth/me');

  // posts
  r = await call('/posts', 'POST', { title: 'Hi', content: 'Body' });
  assert.equal(r.status, 401); ok('create post requires auth');
  r = await call('/posts', 'POST', { title: 'Hello', content: 'First post' }, alice);
  assert.equal(r.status, 201); const pid = r.data.id; ok('create post');
  r = await call('/posts');
  assert.equal(r.data.total, 1); ok('list posts');
  r = await call(`/posts/${pid}`);
  assert.equal(r.data.author, 'alice'); ok('get post');
  r = await call(`/posts/${pid}`, 'PUT', { title: 'Bob edit', content: 'x' }, bob);
  assert.equal(r.status, 403); ok('cannot edit others\' posts');
  r = await call(`/posts/${pid}`, 'PUT', { title: 'Hello v2', content: 'Edited' }, alice);
  assert.equal(r.data.title, 'Hello v2'); ok('edit own post');

  // comments
  r = await call(`/posts/${pid}/comments`, 'POST', { content: 'Nice' });
  assert.equal(r.status, 401); ok('comment requires auth');
  r = await call(`/posts/${pid}/comments`, 'POST', { content: 'Nice post!' }, bob);
  assert.equal(r.status, 201); const cid = r.data.id; ok('add comment');
  r = await call(`/posts/${pid}/comments`);
  assert.equal(r.data.length, 1); ok('list comments');
  r = await call(`/posts/${pid}`);
  assert.equal(r.data.comment_count, 1); ok('comment_count');
  r = await call('/posts/999/comments', 'POST', { content: 'x' }, bob);
  assert.equal(r.status, 404); ok('comment on missing post 404');

  r = await call('/auth/register', 'POST', { username: 'carol', email: 'c@x.com', password: 'secret3' });
  const carol = r.data.token;
  r = await call(`/comments/${cid}`, 'DELETE', null, carol);
  assert.equal(r.status, 403); ok('stranger cannot delete comment');
  r = await call(`/comments/${cid}`, 'DELETE', null, alice);
  assert.equal(r.status, 204); ok('post owner can delete comment');

  // delete post cascades
  await call(`/posts/${pid}/comments`, 'POST', { content: 'again' }, bob);
  r = await call(`/posts/${pid}`, 'DELETE', null, bob);
  assert.equal(r.status, 403); ok('cannot delete others\' posts');
  r = await call(`/posts/${pid}`, 'DELETE', null, alice);
  assert.equal(r.status, 204); ok('delete own post');
  r = await call(`/posts/${pid}`);
  assert.equal(r.status, 404); ok('deleted post is gone');

  console.log('\nAll tests passed');
  server.close();
})().catch((e) => { console.error('FAILED:', e); process.exit(1); });
