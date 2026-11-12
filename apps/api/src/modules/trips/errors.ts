import { ErrorCode } from '@trplanner/shared';
import { DomainError } from '../../lib/errors.js';

export class TripNotFoundError extends DomainError {
  constructor() {
    super(ErrorCode.TRIP_NOT_FOUND, 404, 'Trip not found');
  }
}
