export function isValidCalendarDate(
  value: string
): boolean {

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const year = Number(value.slice(0, 4));

  if (year < 1900 || year > 9998) {
    return false;
  }

  const date = new Date(
    `${value}T00:00:00.000Z`
  );

  if (Number.isNaN(date.getTime())) {
    return false;
  }

  return date.toISOString().slice(0, 10) === value;
}

export function getAuditDateRange(
  from: string,
  to: string
) {

  if (
    (from && !isValidCalendarDate(from)) ||
    (to && !isValidCalendarDate(to))
  ) {
    return {
      valid: false,
      error: 'Enter valid calendar dates.',
      from: undefined,
      to: undefined,
    };
  }

  if (from && to && from > to) {

    return {
      valid: false,
      error: 'The start date cannot be after the end date.',
      from: undefined,
      to: undefined,
    };
  }

  const start = from
    ? new Date(
        `${from}T00:00:00+02:00`
      ).toISOString()
    : undefined;

  const end = to
    ? new Date(
        new Date(
          `${to}T00:00:00+02:00`
        ).getTime() + 86400000
      ).toISOString()
    : undefined;

  return {
    valid: true,
    error: null,
    from: start,
    to: end,
  };
}