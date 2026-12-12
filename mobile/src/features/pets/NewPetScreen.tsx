import { useRouter } from 'expo-router';
import { Screen } from '../../shared/ui/Screen';
import { PetForm } from './PetForm';
import { PageHeader } from '../../shared/ui/PageHeader';

export default function NewPetScreen() {
  const router = useRouter();
  const back = () => router.back();
  return (
    <Screen adjustForKeyboard>
      <PageHeader title="新建猫咪档案" />
      <PetForm onSaved={back} onCancel={back} />
    </Screen>
  );
}
