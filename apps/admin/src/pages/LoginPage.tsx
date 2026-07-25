import React, { useState } from 'react';
import { Button, Card, Form, Input, message, Space, Typography } from 'antd';
import { HeartFilled, MobileOutlined, SafetyOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { authApi } from '../api/admin.api';
import { useAuthStore } from '../store/auth.store';

const { Title, Text } = Typography;

// The API requires E.164 (+919876543210). Accept what admins naturally type —
// "7747861907", "07747861907", "91 7747861907", "+91 77478 61907" — and
// normalise it, defaulting to the +91 country code.
function toE164(raw: string): string {
  const trimmed = raw.trim();
  const hadPlus = trimmed.startsWith('+');
  let digits = trimmed.replace(/\D/g, '');
  if (hadPlus) return '+' + digits;
  if (digits.length === 10) return '+91' + digits;           // bare Indian mobile
  if (digits.length === 11 && digits.startsWith('0')) return '+91' + digits.slice(1);
  if (digits.length === 12 && digits.startsWith('91')) return '+' + digits;
  return '+' + digits;
}

// Backend errors come back as { error: { message: string | string[] } };
// reading data.message alone silently hid the real reason.
function apiErrorMessage(err: unknown, fallback: string): string {
  const e = err as { response?: { data?: { message?: unknown; error?: { message?: unknown } } } };
  const raw = e?.response?.data?.error?.message ?? e?.response?.data?.message;
  if (Array.isArray(raw)) return raw.join(', ');
  if (typeof raw === 'string' && raw.trim()) return raw;
  return fallback;
}

export default function LoginPage() {
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const login = useAuthStore(s => s.login);

  const handleSendOtp = async (values: { phone: string }) => {
    setLoading(true);
    const e164 = toE164(values.phone);
    try {
      await authApi.sendOtp(e164);
      setPhone(e164); // verify-otp must use the same normalised number
      setStep('otp');
      message.success('OTP sent successfully');
    } catch (err: unknown) {
      message.error(apiErrorMessage(err, 'Failed to send OTP'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (values: { otp: string }) => {
    setLoading(true);
    try {
      const result = await authApi.verifyOtp(phone, values.otp);
      if (result.isNewUser || !result.accessToken || !result.user) {
        message.error('No admin account found for this number');
        return;
      }
      if (!['ADMIN', 'SUPER_ADMIN'].includes(result.user.role)) {
        message.error('Access denied: admin role required');
        return;
      }
      login(result.user, result.accessToken, result.refreshToken!);
      navigate('/');
    } catch (err: unknown) {
      message.error(apiErrorMessage(err, 'Invalid OTP'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center',
      justifyContent: 'center', background: '#f5f5f5',
    }}>
      <Card style={{ width: 400, boxShadow: '0 4px 24px rgba(0,0,0,0.10)' }}>
        <Space direction="vertical" size="large" style={{ width: '100%', textAlign: 'center' }}>
          <div>
            <HeartFilled style={{ color: '#c0392b', fontSize: 48, marginBottom: 8 }} />
            <Title level={3} style={{ margin: 0 }}>Admin Portal</Title>
            <Text type="secondary">Blood Donation Management</Text>
          </div>

          {step === 'phone' ? (
            <Form layout="vertical" onFinish={handleSendOtp}>
              <Form.Item
                name="phone"
                label="Phone Number"
                rules={[{ required: true, message: 'Enter your phone number' }]}
              >
                <Input
                  prefix={<MobileOutlined />}
                  placeholder="9876543210"
                  size="large"
                />
              </Form.Item>
              <Text type="secondary" style={{ display: 'block', marginTop: -12, marginBottom: 12, fontSize: 12 }}>
                Indian numbers work without the country code — +91 is added automatically.
              </Text>
              <Form.Item style={{ marginBottom: 0 }}>
                <Button type="primary" htmlType="submit" size="large" block loading={loading}
                  style={{ background: '#c0392b', borderColor: '#c0392b' }}>
                  Send OTP
                </Button>
              </Form.Item>
            </Form>
          ) : (
            <Form layout="vertical" onFinish={handleVerifyOtp}>
              <Text style={{ display: 'block', marginBottom: 16 }}>
                OTP sent to <strong>{phone}</strong>
              </Text>
              <Form.Item
                name="otp"
                label="Enter OTP"
                rules={[{ required: true, len: 6, message: 'Enter the 6-digit OTP' }]}
              >
                <Input
                  prefix={<SafetyOutlined />}
                  placeholder="123456"
                  size="large"
                  maxLength={6}
                />
              </Form.Item>
              <Space style={{ width: '100%' }}>
                <Button onClick={() => setStep('phone')} size="large" style={{ flex: 1 }}>
                  Back
                </Button>
                <Button type="primary" htmlType="submit" size="large" loading={loading}
                  style={{ flex: 2, background: '#c0392b', borderColor: '#c0392b' }}>
                  Verify & Login
                </Button>
              </Space>
            </Form>
          )}
        </Space>
      </Card>
    </div>
  );
}
