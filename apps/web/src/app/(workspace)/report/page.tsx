import ContentReport from '../../../components/ContentReport';

export default async function ReportPage({
  searchParams,
}: {
  searchParams: Promise<{
    type?: string | string[];
    id?: string | string[];
  }>;
}) {

  const params = await searchParams;

  return (
    <ContentReport
      initialType={
        typeof params.type === 'string'
          ? params.type
          : undefined
      }
      initialId={
        typeof params.id === 'string'
          ? params.id
          : undefined
      }
    />
  );
}
