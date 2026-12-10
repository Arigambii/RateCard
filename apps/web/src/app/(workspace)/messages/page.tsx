import DirectMessages from '../../../components/DirectMessages';

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{
    to?: string | string[];
  }>;
}) {

  const params = await searchParams;

  return (
    <DirectMessages
      targetHandle={
        typeof params.to === 'string'
          ? params.to
          : undefined
      }
    />
  );
}
