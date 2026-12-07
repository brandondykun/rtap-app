import { Text } from 'react-native';

import { FormSheet } from '@/components/ui/FormSheet';
import { SheetButtons } from '@/components/ui/SheetButtons';
import { TextField } from '@/components/ui/TextField';

type Props = {
  title: string;
  name: string;
  onChangeName: (name: string) => void;
  submitLabel: string;
  onSubmit: () => void;
  onCancel: () => void;
  error: string | null;
};

/** The mission name sheet shared by New mission and Rename mission. */
export function MissionNameForm({ title, onCancel, ...fields }: Props) {
  return (
    <FormSheet testID="mission-name-form" title={title} onClose={onCancel}>
      <MissionNameFields onCancel={onCancel} {...fields} />
    </FormSheet>
  );
}

/** The name field, any error, and the sheet's buttons: inside a FormSheet (also a mission's ⋯ sheet, for Rename). */
export function MissionNameFields({ name, onChangeName, submitLabel, onSubmit, onCancel, error }: Omit<Props, 'title'>) {
  return (
    <>
      <TextField
        clearable
        accessibilityLabel="Mission name"
        value={name}
        onChangeText={onChangeName}
        autoFocus
        selectTextOnFocus
        returnKeyType="done"
        onSubmitEditing={onSubmit}
        placeholder="Mission name"
        invalid={error !== null}
      />
      {error ? <Text className="text-sm text-danger">{error}</Text> : null}
      <SheetButtons submitLabel={submitLabel} onSubmit={onSubmit} onCancel={onCancel} />
    </>
  );
}
