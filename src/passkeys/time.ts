/** The time as it is kept in this layer's rows: whole seconds. */
export const secondsOf = (date: Date): number =>
  Math.floor(date.getTime() / 1000);
