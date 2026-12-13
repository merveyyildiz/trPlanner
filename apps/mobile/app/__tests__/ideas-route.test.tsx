import { render } from '@testing-library/react-native';

import IdeasRoute from '../(app)/trips/[tripId]/(tabs)/days/ideas';

const mockDayScreen = jest.fn();
let mockParams: Record<string, string | undefined> = {};

jest.mock('expo-router', () => ({ useGlobalSearchParams: () => mockParams }));
jest.mock('@/features/itinerary/components/DayScreen', () => ({
  DayScreen: (props: Record<string, unknown>) => {
    mockDayScreen(props);
    return null;
  },
}));

describe('Fikirler route', () => {
  beforeEach(() => mockDayScreen.mockClear());

  it('hands the ?open= request to the same screen a day uses (notification tap on a moved item)', () => {
    mockParams = { tripId: 'trip-1', open: 'item:abc' };
    render(<IdeasRoute />);
    expect(mockDayScreen).toHaveBeenCalledWith({ tripId: 'trip-1', dayId: null, open: 'item:abc' });
  });

  it('opens Fikirler plainly without the param', () => {
    mockParams = { tripId: 'trip-1' };
    render(<IdeasRoute />);
    expect(mockDayScreen).toHaveBeenCalledWith({ tripId: 'trip-1', dayId: null, open: undefined });
  });
});
