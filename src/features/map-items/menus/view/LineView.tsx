import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { lineTypeInfo, lineTypeOf } from '@/features/symbology/line-types';
import { formatDistance } from '@/lib/geo/format/measure';
import { useTheme } from '@/theme/ThemeProvider';
import { VALUE_TEXT_CLASS } from '@/theme/value-colors';

import { parseLineGeometry } from '../../geometry';
import { totalLength } from '../../line-measure';
import type { MapItemSnapshot } from '../../repository';
import { LineSample } from '../LineSample';
import { IdentityBlock } from './IdentityBlock';
import { ItemPoints } from './ItemPoints';
import { NotesPreview } from './NotesPreview';
import { ShapeActions } from './ShapeActions';

/**
 * The condensed read-only view of a line: what it is and how long (on its own line, so it wraps rather than being cut off
 * in landscape), actions, its points, notes. No data card.
 */
export function LineView({ item, hidden, status, onEditNotes, onDelete }: { item: MapItemSnapshot; hidden: boolean; status?: ReactNode; onEditNotes?: () => void; onDelete?: () => void }) {
  const { colors } = useTheme();
  const points = parseLineGeometry(item.geometry);
  if (!points) return null;
  const lineType = lineTypeOf(item.style);
  const typeLabel = lineTypeInfo(lineType).label;
  const rest = ` · ${points.length} points`;
  const length = formatDistance(totalLength(points));
  return (
    <View className="gap-3 px-4 pb-4">
      <IdentityBlock
        testID="line-title"
        accessibilityLabel={`${item.name}, ${typeLabel}${rest}, ${length} long${hidden ? ', hidden' : ''}`}
        icon={
          <View className="w-10 items-center">
            <LineSample lineType={lineType} width={36} />
          </View>
        }
        name={item.name}
        lead={typeLabel}
        // Lines are drawn in the friendly color (as LineSample does).
        leadColor={colors.friendly}
        rest={rest}
        detail={
          <>
            <Text testID="line-length" className={VALUE_TEXT_CLASS.distance}>
              {length}
            </Text>
            {' long'}
          </>
        }
        hidden={hidden}
      />
      {status}
      <ShapeActions id={item.id} lengths hidden={hidden} onDelete={onDelete} />
      <ItemPoints points={points} />
      <NotesPreview notes={item.notes} onEdit={onEditNotes} />
    </View>
  );
}
