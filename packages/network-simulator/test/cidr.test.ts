import { describe, expect, it } from 'vitest';
import {
  cidrContainsCidr,
  cidrContainsIp,
  cidrOverlaps,
  intToIp,
  ipToInt,
  isPrivateIp,
  isReservedIp,
  isValidCidr,
  parseCidr,
  splitCidr,
  usableHostCount,
} from '../src';

describe('ip / cidr parsing', () => {
  it('round-trips addresses as unsigned integers', () => {
    expect(ipToInt('0.0.0.0')).toBe(0);
    expect(ipToInt('255.255.255.255')).toBe(4294967295);
    expect(intToIp(ipToInt('10.10.1.10'))).toBe('10.10.1.10');
  });
  it('rejects invalid addresses and CIDRs', () => {
    expect(() => ipToInt('256.1.1.1')).toThrow();
    expect(() => ipToInt('01.1.1.1')).toThrow();
    expect(isValidCidr('10.0.0.0/33')).toBe(false);
    expect(isValidCidr('10.0.0.1/24')).toBe(false); // host bits set
    expect(isValidCidr('10.0.0.1/24', false)).toBe(true);
    expect(isValidCidr('10.0.0.0')).toBe(false);
  });
  it('explains host bits in the error', () => {
    expect(() => parseCidr('10.10.1.5/16')).toThrow(/10\.10\.0\.0\/16/);
  });
});

describe('containment and overlap', () => {
  it('handles /0 and /32', () => {
    expect(cidrContainsIp('0.0.0.0/0', '8.8.8.8')).toBe(true);
    expect(cidrContainsIp('10.10.1.10/32', '10.10.1.10')).toBe(true);
    expect(cidrContainsIp('10.10.1.10/32', '10.10.1.11')).toBe(false);
  });
  it('detects subnet inside vpc', () => {
    expect(cidrContainsCidr('10.10.0.0/16', '10.10.4.0/24')).toBe(true);
    expect(cidrContainsCidr('10.10.0.0/16', '10.11.0.0/24')).toBe(false);
    expect(cidrContainsCidr('10.10.1.0/24', '10.10.0.0/16')).toBe(false);
  });
  it('detects overlaps in both directions', () => {
    expect(cidrOverlaps('10.20.2.0/23', '10.20.3.0/24')).toBe(true);
    expect(cidrOverlaps('10.20.3.0/24', '10.20.2.0/23')).toBe(true);
    expect(cidrOverlaps('10.20.2.0/24', '10.20.3.0/24')).toBe(false);
  });
});

describe('IPAM', () => {
  it('counts usable hosts per platform', () => {
    expect(usableHostCount('10.10.1.0/24', 'aws')).toBe(251);
    expect(usableHostCount('10.10.1.0/24', 'azure')).toBe(251);
    expect(usableHostCount('10.10.1.0/24', 'gcp')).toBe(252);
    expect(usableHostCount('10.10.1.0/24', 'oci')).toBe(253);
  });
  it('knows reserved addresses', () => {
    expect(isReservedIp('10.10.1.0/24', '10.10.1.3', 'aws')).toBe(true);
    expect(isReservedIp('10.10.1.0/24', '10.10.1.3', 'oci')).toBe(false);
    expect(isReservedIp('10.10.1.0/24', '10.10.1.255', 'oci')).toBe(true);
  });
  it('splits a VPC into subnets', () => {
    expect(splitCidr('10.10.0.0/16', 18)).toEqual(['10.10.0.0/18', '10.10.64.0/18', '10.10.128.0/18', '10.10.192.0/18']);
  });
  it('classifies private addresses', () => {
    expect(isPrivateIp('10.1.2.3')).toBe(true);
    expect(isPrivateIp('172.31.0.1')).toBe(true);
    expect(isPrivateIp('172.32.0.1')).toBe(false);
    expect(isPrivateIp('203.0.113.10')).toBe(false);
  });
});
