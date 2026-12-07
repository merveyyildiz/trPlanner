import { Bus, Car, Plane, Route, Ship, TrainFront, type LucideIcon } from 'lucide-react-native';
import type { TransportMode } from '@trplanner/shared';

export function modeIcon(mode: TransportMode): LucideIcon {
  switch (mode) {
    case 'flight':
      return Plane;
    case 'train':
      return TrainFront;
    case 'bus':
      return Bus;
    case 'ferry':
      return Ship;
    case 'car':
      return Car;
    case 'other':
      return Route;
    default: {
      const unreachable: never = mode;
      return unreachable;
    }
  }
}
