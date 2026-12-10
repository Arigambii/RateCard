import {
  useCallback,
  useState,
} from 'react';

import {
  AppState,
  Linking,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  useFocusEffect,
} from '@react-navigation/native';

import {
  getPublicExternalPlatforms,
  formatMetric,
  formatMetricSource,
  isSafeProfileUrl,
  metricLabels,
  type PublicExternalAccount,
} from '../lib/externalPlatforms';

type Props = {
  handle: string;
};

export default function PublicExternalPlatforms({
  handle,
}: Props) {
  return (
    <PlatformSection
      key={handle}
      handle={handle}
    />
  );
}

function PlatformSection({ handle }: Props) {
  const [accounts, setAccounts] =
    useState<PublicExternalAccount[]>([]);

  const [failed, setFailed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      let busy = false;

      async function refresh() {
        if (!active || busy) return;

        busy = true;

        try {
          const records =
            await getPublicExternalPlatforms(handle);

          if (!active) return;

          setAccounts(records);
          setFailed(false);
        } catch {
          if (!active) return;

          setAccounts([]);
          setFailed(true);
        } finally {
          busy = false;
        }
      }

      void refresh();

      const interval = setInterval(() => {
        if (AppState.currentState === 'active') {
          void refresh();
        }
      }, 60000);

      const subscription =
        AppState.addEventListener(
          'change',
          (state) => {
            if (state === 'active') {
              void refresh();
            }
          }
        );

      return () => {
        active = false;
        clearInterval(interval);
        subscription.remove();
      };
    }, [handle])
  );

  async function openProfile(url: string) {
    if (!isSafeProfileUrl(url)) return;

    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert(
        'Unable to open link',
        'Please try again.'
      );
    }
  }

  if (failed) {
    return (
      <View style={styles.container}>
        <Text style={styles.heading}>
          Platforms & audience
        </Text>

        <Text style={styles.description}>
          Platform information is temporarily unavailable.
        </Text>
      </View>
    );
  }

  if (accounts.length === 0) {
    return null;
  }

  return (
    <View style={styles.container}>
      <Text style={styles.eyebrow}>
        PROFESSIONAL PRESENCE
      </Text>

      <Text style={styles.heading}>
        Platforms & audience
      </Text>

      <Text style={styles.description}>
        Explore this professional's external
        platforms and audience.
      </Text>

      {accounts.map((account) => (
        <View
          key={account.account_id}
          style={styles.card}
        >
          <View style={styles.header}>
            <View style={styles.monogram}>
              <Text style={styles.monogramText}>
                {account.platform_name
                  .slice(0, 2)
                  .toUpperCase()}
              </Text>
            </View>

            <View style={{ flex: 1 }}>
              <Text style={styles.platformName}>
                {account.platform_name}
              </Text>

              <Text style={styles.description}>
                {account.account_name}
              </Text>

              {account.handle ? (
                <Text style={styles.smallText}>
                  {account.handle}
                </Text>
              ) : null}
            </View>
          </View>

          {account.description ? (
            <Text style={styles.description}>
              {account.description}
            </Text>
          ) : null}

          {account.metrics.map((metric) => (
            <View
              key={
                metric.metric_type +
                ':' +
                (metric.custom_metric_label ?? '')
              }
              style={styles.metricCard}
            >
              <Text style={styles.metricValue}>
                {formatMetric(metric.metric_value)}
              </Text>

              <Text style={styles.metricLabel}>
                {metric.custom_metric_label ??
                  metricLabels[metric.metric_type]}
              </Text>

              <Text style={styles.smallText}>
                {formatMetricSource(metric.metric_source)}
              </Text>

              <Text style={styles.smallText}>
                Updated{' '}
                {new Date(
                  metric.recorded_at
                ).toLocaleDateString()}
              </Text>
            </View>
          ))}

          {isSafeProfileUrl(account.profile_url) && (
            <Pressable
              accessibilityRole="link"
              onPress={() =>
                void openProfile(account.profile_url)
              }
              style={styles.linkButton}
            >
              <Text style={styles.link}>
                View {account.platform_name} profile
                {' \u2197'}
              </Text>
            </Pressable>
          )}
        </View>
      ))}

      <Text style={styles.footer}>
        Audience measurements are identified by
        their source. Audiences across platforms
        may overlap.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d3d8d0',
    borderRadius: 14,
    padding: 18,
    marginVertical: 16,
    gap: 12,
  },

  eyebrow: {
    color: '#526258',
    fontSize: 10,
    letterSpacing: 2,
    fontWeight: '600',
  },

  heading: {
    color: '#183e2e',
    fontSize: 23,
    fontWeight: '600',
  },

  description: {
    color: '#526258',
    fontSize: 14,
    lineHeight: 21,
  },

  card: {
    borderWidth: 1,
    borderColor: '#d3d8d0',
    borderRadius: 10,
    padding: 14,
    gap: 12,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },

  monogram: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#edf2ed',
    alignItems: 'center',
    justifyContent: 'center',
  },

  monogramText: {
    color: '#183e2e',
    fontSize: 16,
    fontWeight: '700',
  },

  platformName: {
    color: '#183e2e',
    fontSize: 17,
    fontWeight: '600',
  },

  metricCard: {
    backgroundColor: '#f6f5ef',
    borderRadius: 8,
    padding: 14,
    gap: 5,
  },

  metricValue: {
    color: '#183e2e',
    fontSize: 28,
    fontWeight: '600',
  },

  metricLabel: {
    color: '#18241e',
    fontSize: 13,
    fontWeight: '500',
  },

  smallText: {
    color: '#526258',
    fontSize: 12,
    lineHeight: 18,
  },

  linkButton: {
    minHeight: 44,
    justifyContent: 'center',
  },

  link: {
    color: '#183e2e',
    fontSize: 13,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },

  footer: {
    borderTopWidth: 1,
    borderTopColor: '#d3d8d0',
    paddingTop: 14,
    color: '#858d88',
    fontSize: 12,
    lineHeight: 19,
  },
});
