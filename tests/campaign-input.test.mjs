import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normaliseCampaignHashtags,
  normaliseCampaignReference,
} from '../apps/web/src/lib/campaignInput.ts';

test('Multiple hashtags are normalised and deduplicated', () => {
  assert.equal(
    normaliseCampaignHashtags('Fashion, #CapeTown #fashion'),
    '#Fashion #CapeTown'
  );

  assert.equal(normaliseCampaignHashtags(' '), null);
  assert.throws(() => normaliseCampaignHashtags('#bad!'));

  assert.throws(() => normaliseCampaignHashtags(
    Array.from({length:11}, (_,i) => `#t${i}`).join(' ')
  ));
});

test('Short and legacy references remain supported', () => {
  assert.equal(normaliseCampaignReference('r7kc28'), 'R7K-C28');
  assert.equal(normaliseCampaignReference('r7k-c28'), 'R7K-C28');

  const legacy = 'RC-' + 'A'.repeat(32);

  assert.equal(normaliseCampaignReference(legacy), legacy);
  assert.throws(() => normaliseCampaignReference('O0I-123'));
});