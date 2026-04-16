export const createRequestGate = () => {
  let activeRequestId = 0

  return {
    invalidate() {
      activeRequestId += 1
      return activeRequestId
    },
    issue() {
      activeRequestId += 1
      return activeRequestId
    },
    isActive(requestId) {
      return Number(requestId) === activeRequestId
    }
  }
}
