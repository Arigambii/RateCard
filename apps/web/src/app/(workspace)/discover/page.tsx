import PersonalizedDiscovery from '../../../components/PersonalizedDiscovery';

import ProfessionalDirectory from './ProfessionalDirectory';

export default function DiscoverPage() {
  return (
    <PersonalizedDiscovery
      directory={<ProfessionalDirectory />}
    />
  );
}
