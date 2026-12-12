import { useScreenOperationGuard } from '../lib/useScreenOperationGuard';
import type { ScreenOperation } from '../lib/screenOperationGuard';

import {
  useCallback,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  useFocusEffect,
} from '@react-navigation/native';

import {
  SafeAreaView,
} from 'react-native-safe-area-context';

import type {
  NativeStackScreenProps,
} from '@react-navigation/native-stack';

import type {
  ProfileStackParamList,
} from '../types/navigation';

import {
  loadPortfolio,
  type Project,
  type PortfolioIdentity,
} from '../lib/portfolio';

import {
  selectImage,
  formatFileSize,
  getMediaError,
  MAX_PROJECT_IMAGES,
  MAX_ALT_TEXT,
  MAX_CAPTION,
  type SelectedImage,
} from '../lib/media';

import {
  loadPortfolioMedia,
  addPortfolioImage,
  removePortfolioImage,
  type PortfolioMediaItem,
} from '../lib/portfolioMedia';

type Props = NativeStackScreenProps<
  ProfileStackParamList,
  'PortfolioMedia'
>;

export default function PortfolioMediaScreen({
  navigation,
  route,
}: Props) {

  const { projectId } = route.params;

  const [identity, setIdentity] =
    useState<PortfolioIdentity | null>(null);

  const [project, setProject] =
    useState<Project | null>(null);

  const [media, setMedia] =
    useState<PortfolioMediaItem[]>([]);

  const [selected, setSelected] =
    useState<SelectedImage | null>(null);

  const [altText, setAltText] = useState('');
  const [caption, setCaption] = useState('');

  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState(false);

  const {
    interactive,
    capture,
    isCurrent,
    verify,
  } = useScreenOperationGuard();

  const validatedOperation = useRef<ScreenOperation | null>(null);
  const selectedOperation = useRef<ScreenOperation | null>(null);
  const focused = useRef(false);
  const operationLock = useRef(false);
  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    const operation = capture();

    if (!operation || !focused.current) return;

    const id = ++requestId.current;
    validatedOperation.current = null;
    selectedOperation.current = null;

    setSelected(null);
    setAltText('');
    setCaption('');

    setLoading(true);
    setReady(false);

    try {
      await verify(operation);

      const result = await loadPortfolio(operation.scope);

      await verify(operation);

      if (id !== requestId.current || !focused.current) return;

      if (!result.identity) {
        throw new Error(
          'Professional identity not found.'
        );
      }

      const currentProject =
        result.projects.find(
          item => item.id === projectId
        );

      if (!currentProject) {
        throw new Error(
          'Project not found or access denied.'
        );
      }

      const items = await loadPortfolioMedia(
        result.identity.id,
        currentProject.id,
        operation.scope
      );

      await verify(operation);

      if (id !== requestId.current || !isCurrent(operation) || !focused.current) return;

      setIdentity(result.identity);
      setProject(currentProject);
      setMedia(items);
      validatedOperation.current = operation;
      setReady(true);

    } catch (error) {
      if (id !== requestId.current || !isCurrent(operation) || !focused.current) return;

      setIdentity(null);
      setProject(null);
      setMedia([]);
      setSuccess(false);
      setMessage(getMediaError(error));

    } finally {
      if (id === requestId.current && isCurrent(operation) && focused.current) {
        setLoading(false);
      }
    }
  }, [projectId, capture, isCurrent, verify]);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;

      if (interactive) {
        void refresh();
      } else {
        validatedOperation.current = null;
        selectedOperation.current = null;
        setReady(false);
        setSelected(null);
        setAltText('');
        setCaption('');
        setMedia([]);
      }

      return () => {
        focused.current = false;
        requestId.current++;
        validatedOperation.current = null;
        selectedOperation.current = null;
      };
    }, [interactive, refresh])
  );

  function clearSelection() {
    selectedOperation.current = null;
    setSelected(null);
    setAltText('');
    setCaption('');
  }

  async function chooseImage() {
    const operation = validatedOperation.current;

    if (
      !focused.current ||
      !isCurrent(operation) ||
      operationLock.current ||
      !ready ||
      loading
    ) {
      return;
    }

    operationLock.current = true;
    setBusy(true);
    setMessage('');
    setSuccess(false);

    try {
      await verify(operation);

      if (
        !focused.current ||
        operation !== validatedOperation.current
      ) return;

      const image = await selectImage('portfolio');

      await verify(operation);

      if (
        !focused.current ||
        operation !== validatedOperation.current
      ) return;

      if (image) {
        selectedOperation.current = operation;
        setSelected(image);
      }

    } catch (error) {
      if (
        !focused.current ||
        !isCurrent(operation) ||
        operation !== validatedOperation.current
      ) return;

      setMessage(getMediaError(error));

    } finally {
      operationLock.current = false;
      setBusy(false);
    }
  }

  async function uploadSelectedImage() {
    const operation = validatedOperation.current;

    if (
      !focused.current ||
      !isCurrent(operation) ||
      selectedOperation.current !== operation ||
      !identity ||
      !project ||
      !selected ||
      !ready ||
      operationLock.current
    ) {
      return;
    }

    operationLock.current = true;
    setBusy(true);
    setMessage('');
    setSuccess(false);

    try {
      await verify(operation);

      if (
        !focused.current ||
        operation !== validatedOperation.current ||
        selectedOperation.current !== operation
      ) return;

      selectedOperation.current = null;

      await addPortfolioImage(
        identity.id,
        project.id,
        selected,
        altText,
        caption,
        operation.scope
      );

      await verify(operation);

      if (
        !focused.current ||
        operation !== validatedOperation.current
      ) return;

      clearSelection();
      setSuccess(true);
      setMessage('Image uploaded successfully.');

    } catch (error) {
      if (
        !focused.current ||
        !isCurrent(operation) ||
        operation !== validatedOperation.current
      ) return;

      setMessage(getMediaError(error));

      // Require a new selection after an uncertain
      // upload or registration outcome.

      clearSelection();

    } finally {
      try {
        if (focused.current && capture()) {
          await refresh();
        }
      } finally {
        operationLock.current = false;
        setBusy(false);
      }
    }
  }

  async function performRemove(
    item: PortfolioMediaItem,
    operation: ScreenOperation
  ) {
    if (
      !focused.current ||
      !isCurrent(operation) ||
      operation !== validatedOperation.current ||
      operationLock.current ||
      !ready
    ) {
      return;
    }

    operationLock.current = true;

    setBusy(true);
    setMessage('');
    setSuccess(false);

    try {
      await verify(operation);

      if (
        !focused.current ||
        operation !== validatedOperation.current
      ) return;

      await removePortfolioImage(item, operation.scope);

      await verify(operation);

      if (
        !focused.current ||
        operation !== validatedOperation.current
      ) return;

      setSuccess(true);
      setMessage('Image removed successfully.');

    } catch (error) {
      if (
        !focused.current ||
        !isCurrent(operation) ||
        operation !== validatedOperation.current
      ) return;

      setMessage(getMediaError(error));

    } finally {
      try {
        if (focused.current && capture()) {
          await refresh();
        }
      } finally {
        operationLock.current = false;
        setBusy(false);
      }
    }
  }

  function confirmRemove(
    item: PortfolioMediaItem
  ) {
    const operation = validatedOperation.current;

    if (
      !focused.current ||
      !isCurrent(operation) ||
      operationLock.current ||
      !ready ||
      loading
    ) return;

    Alert.alert(
      'Remove image?',
      'Permanently remove this image from your project?',
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () =>
            void performRemove(item, operation),
        },
      ]
    );
  }

  function handleBack() {
    const operation = capture();

    if (
      !focused.current ||
      !operation ||
      operationLock.current
    ) return;

    if (!selected) {
      navigation.goBack();
      return;
    }

    Alert.alert(
      'Discard selected image?',
      'Your selected image has not been uploaded.',
      [
        {
          text: 'Keep editing',
          style: 'cancel',
        },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            if (focused.current && isCurrent(operation)) {
              navigation.goBack();
            }
          },
        },
      ]
    );
  }

  const disabled =
    busy ||
    loading ||
    !ready ||
    !interactive ||
    !isCurrent(validatedOperation.current);

  const publiclyVisible =
    identity?.status === 'published' &&
    identity?.audience === 'public' &&
    project?.status === 'published';

  return (
    <SafeAreaView
      style={styles.screen}
      edges={['top']}
    >
      <KeyboardAvoidingView
        style={styles.screen}
        behavior={
          Platform.OS === 'ios'
            ? 'padding'
            : undefined
        }
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Pressable
            disabled={busy}
            onPress={handleBack}
          >
            <Text style={styles.back}>
              Back to portfolio
            </Text>
          </Pressable>

          <Text style={styles.eyebrow}>
            PORTFOLIO MEDIA
          </Text>

          <Text style={styles.title}>
            Project images.
          </Text>

          {project && (
            <Text style={styles.heading}>
              {project.title}
            </Text>
          )}

          <Text style={styles.description}>
            Showcase the work behind your project.
          </Text>

          {message !== '' && (
            <Text
              accessibilityLiveRegion="polite"
              style={
                success
                  ? styles.success
                  : styles.error
              }
            >
              {message}
            </Text>
          )}

          {loading ? (
            <ActivityIndicator
              size="large"
              color="#183e2e"
              style={{ marginTop: 32 }}
            />
          ) : !ready ? (
            <Pressable
              style={styles.secondaryButton}
              onPress={() => void refresh()}
            >
              <Text style={styles.secondaryText}>
                Try again
              </Text>
            </Pressable>
          ) : (
            <>
              <View style={styles.card}>
                <Text style={styles.heading}>
                  Image capacity
                </Text>

                <Text style={styles.quota}>
                  {media.length}/{MAX_PROJECT_IMAGES}
                </Text>

                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${Math.min(
                          100,
                          media.length /
                            MAX_PROJECT_IMAGES * 100
                        )}%`,
                      },
                    ]}
                  />
                </View>

                <Pressable
                  disabled={disabled}
                  style={styles.secondaryButton}
                  onPress={() => void refresh()}
                >
                  <Text style={styles.secondaryText}>
                    Refresh images
                  </Text>
                </Pressable>
              </View>

              {publiclyVisible && (
                <Text style={styles.notice}>
                  This project is publicly visible.
                  Newly uploaded images may be
                  accessible to public visitors.
                </Text>
              )}

              {media.length === 0 && (
                <View style={styles.card}>
                  <Text style={styles.heading}>
                    No images yet.
                  </Text>

                  <Text style={styles.description}>
                    Add images that demonstrate your
                    creative work and achievements.
                  </Text>
                </View>
              )}

              {media.map(item => (
                <View
                  key={item.id}
                  style={styles.mediaCard}
                >
                  {item.signedUrl ? (
                    <Image
                      source={{ uri: item.signedUrl }}
                      style={styles.galleryImage}
                      resizeMode="cover"
                      accessibilityLabel={
                        item.alt_text || 'Project image'
                      }
                      onError={() => {
                        setMedia(previous =>
                          previous.map(record =>
                            record.id === item.id
                              ? {
                                  ...record,
                                  signedUrl: null,
                                }
                              : record
                          )
                        );
                      }}
                    />
                  ) : (
                    <View style={styles.placeholder}>
                      <Text style={styles.helper}>
                        Image unavailable.
                        Refresh images to retry.
                      </Text>
                    </View>
                  )}

                  <View style={styles.mediaBody}>
                    {item.caption && (
                      <Text style={styles.description}>
                        {item.caption}
                      </Text>
                    )}

                    {item.alt_text && (
                      <Text style={styles.helper}>
                        Alternative text: {item.alt_text}
                      </Text>
                    )}

                    <Text style={styles.helper}>
                      Display order: {item.sort_order}
                    </Text>

                    <Pressable
                      disabled={disabled}
                      style={styles.deleteButton}
                      onPress={() =>
                        confirmRemove(item)
                      }
                    >
                      <Text style={styles.deleteText}>
                        Remove image
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ))}

              {media.length < MAX_PROJECT_IMAGES && (
                <View style={styles.card}>
                  <Text style={styles.heading}>
                    Add project image
                  </Text>

                  <Text style={styles.helper}>
                    JPEG, PNG or WebP image data.
                    Maximum 10 MiB per image.
                  </Text>

                  <Pressable
                    disabled={disabled}
                    style={styles.secondaryButton}
                    onPress={() => void chooseImage()}
                  >
                    <Text style={styles.secondaryText}>
                      {selected
                        ? 'Choose another image'
                        : 'Choose from photo library'}
                    </Text>
                  </Pressable>

                  {selected && (
                    <>
                      <Image
                        source={{ uri: selected.uri }}
                        style={styles.preview}
                        resizeMode="contain"
                        accessibilityLabel="Selected image preview"
                      />

                      <Text style={styles.helper}>
                        {selected.fileName}
                      </Text>

                      <Text style={styles.helper}>
                        {formatFileSize(selected.size)}
                        {' - '}
                        {selected.width} x {selected.height}
                      </Text>

                      <Pressable
                        disabled={disabled}
                        onPress={clearSelection}
                        style={styles.secondaryButton}
                      >
                        <Text style={styles.secondaryText}>
                          Clear selection
                        </Text>
                      </Pressable>
                    </>
                  )}

                  <Text style={styles.label}>
                    Alternative text
                  </Text>

                  <TextInput
                    accessibilityLabel="Alternative text"
                    value={altText}
                    onChangeText={setAltText}
                    maxLength={MAX_ALT_TEXT}
                    editable={!disabled}
                    placeholder="Briefly describe the image"
                    placeholderTextColor="#858d88"
                    style={styles.input}
                  />

                  <Text style={styles.helper}>
                    Helps visitors using screen readers.
                  </Text>

                  <Text style={styles.label}>
                    Caption
                  </Text>

                  <TextInput
                    accessibilityLabel="Image caption"
                    value={caption}
                    onChangeText={setCaption}
                    maxLength={MAX_CAPTION}
                    editable={!disabled}
                    multiline
                    placeholder="Explain what this image demonstrates..."
                    placeholderTextColor="#858d88"
                    style={[
                      styles.input,
                      styles.textarea,
                    ]}
                  />

                  <Text style={styles.helper}>
                    {caption.length}/{MAX_CAPTION}
                  </Text>

                  <Pressable
                    disabled={disabled || !selected}
                    style={[
                      styles.primaryButton,
                      (disabled || !selected) &&
                        styles.disabled,
                    ]}
                    onPress={() =>
                      void uploadSelectedImage()
                    }
                  >
                    {busy ? (
                      <ActivityIndicator color="#ffffff" />
                    ) : (
                      <Text style={styles.primaryText}>
                        Upload image
                      </Text>
                    )}
                  </Pressable>
                </View>
              )}

              {media.length >= MAX_PROJECT_IMAGES && (
                <Text style={styles.notice}>
                  This project has reached its
                  image capacity.
                </Text>
              )}

              <Text style={styles.footer}>
                Images are stored privately.
                Public access depends on your
                project and profile visibility.
              </Text>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#f6f5ef',
  },
  content: {
    padding: 24,
    paddingBottom: 48,
  },
  back: {
    color: '#183e2e',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 28,
  },
  eyebrow: {
    color: '#435b4c',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  title: {
    color: '#18241e',
    fontSize: 38,
    fontWeight: '600',
    letterSpacing: -1.2,
    marginVertical: 16,
  },
  heading: {
    color: '#18241e',
    fontSize: 21,
    fontWeight: '600',
    marginBottom: 8,
  },
  description: {
    color: '#526258',
    fontSize: 15,
    lineHeight: 23,
  },
  helper: {
    color: '#526258',
    fontSize: 12,
    lineHeight: 19,
    marginTop: 8,
  },
  card: {
    backgroundColor: '#ffffff',
    borderColor: '#d3d8d0',
    borderWidth: 1,
    borderRadius: 16,
    padding: 20,
    marginTop: 24,
  },
  quota: {
    color: '#183e2e',
    fontSize: 30,
    fontWeight: '600',
  },
  progressTrack: {
    height: 7,
    backgroundColor: '#e3e8e2',
    borderRadius: 10,
    overflow: 'hidden',
    marginTop: 12,
  },
  progressFill: {
    height: 7,
    backgroundColor: '#183e2e',
  },
  notice: {
    color: '#435b4c',
    backgroundColor: '#e4ebe3',
    borderRadius: 8,
    padding: 16,
    marginTop: 20,
    lineHeight: 21,
  },
  mediaCard: {
    backgroundColor: '#ffffff',
    borderColor: '#d3d8d0',
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
    marginTop: 20,
  },
  galleryImage: {
    width: '100%',
    height: 240,
    backgroundColor: '#edf2ed',
  },
  placeholder: {
    height: 200,
    backgroundColor: '#edf2ed',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  mediaBody: {
    padding: 20,
  },
  preview: {
    width: '100%',
    height: 260,
    backgroundColor: '#edf2ed',
    borderRadius: 8,
    marginTop: 16,
  },
  label: {
    color: '#526258',
    fontSize: 14,
    fontWeight: '500',
    marginTop: 20,
    marginBottom: 8,
  },
  input: {
    backgroundColor: '#ffffff',
    color: '#18241e',
    borderColor: '#d3d8d0',
    borderWidth: 1,
    borderRadius: 8,
    padding: 14,
    fontSize: 15,
  },
  textarea: {
    minHeight: 110,
    textAlignVertical: 'top',
  },
  primaryButton: {
    backgroundColor: '#183e2e',
    borderRadius: 8,
    padding: 16,
    alignItems: 'center',
    marginTop: 20,
    minHeight: 52,
  },
  primaryText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
  secondaryButton: {
    backgroundColor: '#ffffff',
    borderColor: '#183e2e',
    borderWidth: 1,
    borderRadius: 8,
    padding: 14,
    alignItems: 'center',
    marginTop: 14,
  },
  secondaryText: {
    color: '#183e2e',
    fontSize: 14,
    fontWeight: '600',
  },
  deleteButton: {
    borderColor: '#e5b8b8',
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    alignItems: 'center',
    marginTop: 16,
  },
  deleteText: {
    color: '#b91c1c',
    fontSize: 13,
    fontWeight: '600',
  },
  disabled: {
    opacity: 0.5,
  },
  success: {
    color: '#15803d',
    backgroundColor: '#f0fdf4',
    borderRadius: 8,
    padding: 16,
    marginTop: 16,
  },
  error: {
    color: '#b91c1c',
    backgroundColor: '#fef2f2',
    borderRadius: 8,
    padding: 16,
    marginTop: 16,
  },
  footer: {
    color: '#526258',
    fontSize: 12,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 32,
  },
});
