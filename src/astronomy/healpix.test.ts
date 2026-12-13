import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUpstreamHipsUrl,
  hipsDirBucket,
  hipsTileCount,
  pix2vecNest,
  selectVisibleHipsTiles,
} from './healpix';

test('HiPS directory bucketing and tile counts follow IVOA specification', () => {
  assert.equal(hipsDirBucket(0), 0);
  assert.equal(hipsDirBucket(9999), 0);
  assert.equal(hipsDirBucket(10000), 10000);
  assert.equal(hipsDirBucket(25432), 20000);
  assert.equal(hipsTileCount(0), 12);
  assert.equal(hipsTileCount(2), 192);
  assert.equal(
    buildUpstreamHipsUrl('dss2-color', 4, 12345),
    'https://alasky.cds.unistra.fr/DSS/DSSColor/Norder4/Dir10000/Npix12345.jpg'
  );
  assert.equal(
    buildUpstreamHipsUrl('2mass-color', 3, 42),
    'https://irsa.ipac.caltech.edu/data/hips/CDS/2MASS/Color/Norder3/Dir0/Npix42.jpg'
  );
});

test('pix2vecNest yields unit vectors and selectVisibleHipsTiles sorts front-to-back', () => {
  const total = hipsTileCount(1);
  for (let i = 0; i < total; i++) {
    const v = pix2vecNest(1, i);
    const len = Math.hypot(v.x, v.y, v.z);
    assert.ok(Math.abs(len - 1) < 1e-10, `Tile ${i} norm was ${len}`);
  }
  const vis = selectVisibleHipsTiles(2, { x: 1, y: 0, z: 0 }, 0.2, 16);
  assert.ok(vis.length > 0 && vis.length <= 16);
  // First selected tile must align closer to +X than the last
  assert.ok(vis[0].centerIcrs.x >= vis[vis.length - 1].centerIcrs.x);
});
