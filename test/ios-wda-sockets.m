// SPDX-License-Identifier: MIT
// Exercise the pinned Runner's actual Network.framework listener on macOS.
#import "FBTCPSocket.h"
#include <arpa/inet.h>
#include <sys/socket.h>
#include <unistd.h>

@interface SocketProbe : NSObject <FBTCPSocketDelegate>
@property(nonatomic, strong) FBTCPSocket *listener;
@property(nonatomic, strong) dispatch_semaphore_t disconnected;
@property(atomic) int accepted;
@property(atomic) int closed;
@end

@implementation SocketProbe
- (void)didClientConnect:(nw_connection_t)client {
  self.accepted++;
}
- (void)client:(nw_connection_t)client didReceiveData:(NSData *)data {
  [self.listener writeData:data toClient:client];
}
- (void)didClientDisconnect:(nw_connection_t)client {
  self.closed++;
  dispatch_semaphore_signal(self.disconnected);
}
@end

static int socketCount(void) {
  int count = 0;
  for (int fd = 0; fd < getdtablesize(); fd++) {
    int type;
    socklen_t length = sizeof(type);
    if (getsockopt(fd, SOL_SOCKET, SO_TYPE, &type, &length) == 0 && type == SOCK_STREAM) count++;
  }
  return count;
}

static BOOL exchange(SocketProbe *probe, BOOL reset) {
  int fd = socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0) return NO;
  struct sockaddr_in addr = {.sin_len = sizeof(addr), .sin_family = AF_INET,
    .sin_port = htons(probe.listener.port), .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
  struct timeval timeout = {.tv_sec = 3};
  struct linger linger = {.l_onoff = 1, .l_linger = 0};
  char reply;
  BOOL ok = setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof(timeout)) == 0 &&
    connect(fd, (struct sockaddr *)&addr, sizeof(addr)) == 0 &&
    send(fd, "x", 1, 0) == 1 && recv(fd, &reply, 1, 0) == 1 && reply == 'x' &&
    (!reset || setsockopt(fd, SOL_SOCKET, SO_LINGER, &linger, sizeof(linger)) == 0);
  close(fd);
  return ok && dispatch_semaphore_wait(probe.disconnected, dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC)) == 0;
}

int main(void) {
  @autoreleasepool {
    SocketProbe *probe = [SocketProbe new];
    probe.disconnected = dispatch_semaphore_create(0);
    probe.listener = [[FBTCPSocket alloc] initWithPort:0];
    probe.listener.delegate = probe;
    if (![probe.listener.interface isEqualToString:@"127.0.0.1"] ||
        ![probe.listener startWithError:NULL] || !exchange(probe, NO)) return 2;
    usleep(100000);
    int before = socketCount();
    for (int i = 0; i < 128; i++) {
      if (!exchange(probe, i % 2)) return 3;
    }
    // Network.framework completes cancellation asynchronously.
    int after = socketCount();
    for (int wait = 0; after > before && wait < 40; wait++) {
      usleep(50000);
      after = socketCount();
    }
    printf("WDA TCP probe: accepted=%d disconnected=%d sockets=%d -> %d\n",
           probe.accepted, probe.closed, before, after);
    [probe.listener stop];
    return probe.accepted == 129 && probe.closed == 129 && after <= before ? 0 : 1;
  }
}
