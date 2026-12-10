import StudioPostView from '../../../components/StudioPostView';

export default async function PostPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return <StudioPostView postId={id} />;
}
